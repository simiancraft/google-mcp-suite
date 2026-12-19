// Live pairwise pass for list_calendar_entries with syncToken, over the built stdio Calendar
// server of the checkout it is given, bound to the dedicated test account.
// Everything it destroys it created: two disposable secondary calendars. Both are deleted and
// confirmed gone from the calendar list, and the list is compared before and after.
// The last part calls calendarList.list directly (no schema in the way) to record what Google
// itself answers for the combinations the input schema refuses. Those calls are reads.
//
// usage: node live.mjs <checkout root>     (after `bun run build` there)
// env:   GOOGLE_MCP_ACCOUNT (the test account label)
//        POLL_MS (pause between delta polls; default 2000), POLL_TRIES (default 20)
//
// Redaction, done here before anything is printed: email addresses (calendar IDs are
// email-shaped) are replaced, the pass's own calendars are shown as [calendar A] and
// [calendar B], and sync and page tokens are shown as the first 8 hex digits of their SHA-256,
// so a reader can see which token was re-sent without the token itself. Entries for calendars
// the pass did not create are counted and not printed.
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [root] = process.argv.slice(2);
const load = (file) => import(pathToFileURL(path.join(root, file)).href);
const { Client } = await load('node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js');
const { StdioClientTransport } = await load('node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js');

const POLL_MS = Number(process.env.POLL_MS ?? 2000);
const POLL_TRIES = Number(process.env.POLL_TRIES ?? 20);
const run = randomBytes(4).toString('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const labels = new Map(); // calendar ID -> [calendar A] / [calendar B]
const tok = (t) => (t === undefined ? undefined : `token#${createHash('sha256').update(t).digest('hex').slice(0, 8)}`);
const redact = (value) => {
  let text = JSON.stringify(value, (k, v) =>
    typeof v === 'string' && /^(syncToken|pageToken|nextSyncToken|nextPageToken)$/.test(k) ? tok(v) : v,
  );
  if (text === undefined) return value;
  for (const [id, label] of labels) text = text.split(id).join(label);
  return JSON.parse(text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g, '[email redacted]'));
};
const out = (label, value) => console.log(JSON.stringify(redact([new Date().toISOString(), label, value])));
const failures = [];
const check = (name, pass, detail) => {
  out(pass ? 'check ok' : 'CHECK FAILED', detail === undefined ? name : { name, detail });
  if (!pass) failures.push(name);
};

const transport = new StdioClientTransport({
  command: 'node',
  args: [path.join(root, 'dist/calendar/index.js')],
  env: { ...process.env },
});
const client = new Client({ name: 'proof-414-live', version: '0' });
await client.connect(transport);

const mine = () => new Set(labels.keys());
const call = async (name, args, { quiet = false, view } = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const ok = r.isError !== true;
  if (!quiet) {
    const result = ok ? (view ? view(r.structuredContent) : r.structuredContent) : { isError: true, text: r.content?.[0]?.text };
    out(`call ${name}`, { input: args, result });
  }
  return { ok, data: r.structuredContent, text: r.content?.[0]?.text };
};
// One page as printed: the pass's own entries in full, the rest counted.
const pageView = (data) => {
  const entries = data?.entries ?? [];
  const own = entries.filter((e) => mine().has(e.id));
  return {
    ownEntries: own,
    otherEntriesNotShown: entries.length - own.length,
    nextPageToken: data?.nextPageToken,
    nextSyncToken: data?.nextSyncToken,
    keys: data ? Object.keys(data).sort() : undefined,
  };
};
// Read to the end: follow nextPageToken, re-sending `args` (syncToken included) on every page,
// until a page carries nextSyncToken.
const drain = async (args, { quiet = true } = {}) => {
  const entries = [];
  const pages = [];
  let pageToken;
  for (let i = 0; i < 300; i++) {
    const input = pageToken === undefined ? args : { ...args, pageToken };
    const r = await call('list_calendar_entries', input, { quiet, view: pageView });
    if (!r.ok) return { ok: false, text: r.text, entries, pages };
    entries.push(...r.data.entries);
    pages.push({
      sent: { ...input },
      entries: r.data.entries.length,
      nextPageToken: r.data.nextPageToken !== undefined,
      nextSyncToken: r.data.nextSyncToken !== undefined,
    });
    if (r.data.nextPageToken === undefined) {
      return { ok: true, entries, pages, checkpoint: r.data.nextSyncToken };
    }
    pageToken = r.data.nextPageToken;
  }
  return { ok: false, text: 'more than 300 pages', entries, pages };
};
const tokenShape = (pages) => ({
  pages: pages.length,
  everyPageBeforeTheLast: pages.slice(0, -1).every((p) => p.nextPageToken && !p.nextSyncToken),
  lastPage: { nextPageToken: pages.at(-1)?.nextPageToken, nextSyncToken: pages.at(-1)?.nextSyncToken },
});
const onlyLastPageCheckpoints = (pages) =>
  pages.length > 0 &&
  pages.slice(0, -1).every((p) => p.nextPageToken && !p.nextSyncToken) &&
  pages.at(-1).nextSyncToken === true &&
  pages.at(-1).nextPageToken === false;
// Poll a delta from one saved token until `done(entries)` holds. The token is re-sent each time.
const deltaUntil = async (label, syncToken, extra, done) => {
  for (let attempt = 1; attempt <= POLL_TRIES; attempt++) {
    const d = await drain({ syncToken, ...extra });
    if (!d.ok) {
      out(`${label}: read failed`, d.text);
      return d;
    }
    if (done(d.entries)) {
      out(`${label}: seen on poll ${attempt}`, {
        pages: d.pages,
        ownEntries: d.entries.filter((e) => mine().has(e.id)),
        otherEntriesNotShown: d.entries.filter((e) => !mine().has(e.id)).length,
        nextSyncToken: d.checkpoint,
      });
      return d;
    }
    await sleep(POLL_MS);
  }
  out(`${label}: not seen after ${POLL_TRIES} polls`, {});
  return { ok: false, entries: [], pages: [] };
};
const entryFor = (entries, id) => entries.filter((e) => e.id === id);
const idSet = (entries) => [...new Set(entries.map((e) => e.id))].sort();

const created = [];
const deleted = new Set();
let before;

try {
  // 0. The served definition.
  const listed = (await client.listTools()).tools.find((t) => t.name === 'list_calendar_entries');
  out('served list_calendar_entries', {
    description: listed.description,
    annotations: listed.annotations,
    inputProperties: Object.keys(listed.inputSchema.properties),
    outputProperties: Object.keys(listed.outputSchema.properties),
  });

  // 1. The account as found, hidden entries included.
  before = await drain({ showHidden: true });
  check('the calendar list is readable before the pass', before.ok, { entries: before.entries.length });

  // 2. A full read, one entry per page so that it paginates when the list has more than one.
  const full = await drain({ maxResults: 1 });
  out('full read, maxResults 1', { pages: full.pages, tokenShape: tokenShape(full.pages) });
  check('full read: only the last page carries nextSyncToken', full.ok && onlyLastPageCheckpoints(full.pages), tokenShape(full.pages));
  check('full read: no request carried a syncToken', full.pages.every((p) => p.sent.syncToken === undefined));
  let checkpoint = full.checkpoint;

  // 3. Resume at once: nothing of ours has changed.
  const quiet = await drain({ syncToken: checkpoint }, { quiet: false });
  check('delta right after the full read: succeeds and yields a new checkpoint', quiet.ok && quiet.checkpoint !== undefined, {
    entries: quiet.entries.length,
    sameTokenAsSent: quiet.checkpoint === checkpoint,
  });
  checkpoint = quiet.checkpoint ?? checkpoint;

  // 4. Create calendar A; the delta from the saved token shows its entry.
  const a = await call('create_calendar', { summary: `prove-414-${run}-A` }, { quiet: true });
  if (!a.ok) throw new Error(`create_calendar A failed: ${a.text}`);
  const A = a.data.id;
  created.push(A);
  labels.set(A, '[calendar A]');
  out('created', { id: A, summary: a.data.summary });
  const sawA = await deltaUntil('delta after creating A', checkpoint, {}, (es) => entryFor(es, A).length > 0);
  check('delta shows the entry for the new calendar A', sawA.ok && entryFor(sawA.entries, A).some((e) => e.deleted !== true && e.hidden !== true));
  check('that delta: only the last page carries nextSyncToken', sawA.ok && onlyLastPageCheckpoints(sawA.pages));
  checkpoint = sawA.checkpoint ?? checkpoint;

  // 5. Hide A; the delta returns it although hidden entries are off by default.
  const hide = await call('update_calendar_entry', { calendarId: A, hidden: true }, { quiet: true });
  check('update_calendar_entry hid A', hide.ok && hide.data.hidden === true, hide.ok ? undefined : hide.text);
  const sawHidden = await deltaUntil('delta after hiding A', checkpoint, {}, (es) => entryFor(es, A).some((e) => e.hidden === true));
  check('delta without showHidden returns the hidden entry, hidden: true', sawHidden.ok);
  checkpoint = sawHidden.checkpoint ?? checkpoint;
  for (const [label, args, expected] of [
    ['read without syncToken, no flags: hidden A is absent', {}, false],
    ['read without syncToken, showHidden false and showDeleted false: hidden A is absent', { showHidden: false, showDeleted: false }, false],
    ['read without syncToken, showHidden true: hidden A is present', { showHidden: true }, true],
  ]) {
    const r = await drain(args);
    check(label, r.ok && (entryFor(r.entries, A).length > 0) === expected, { sent: args, entries: r.entries.length });
  }

  // 6. An observation, not a check: change only a property of the calendar itself (its
  // description), which the reference says a calendarList delta does not report.
  const describeA = await call('update_calendar', { calendarId: A, description: `prove-414 ${run}` }, { quiet: true });
  let propertyOnly = { updated: describeA.ok, polls: 0, appeared: false };
  for (let attempt = 1; describeA.ok && attempt <= 5; attempt++) {
    await sleep(POLL_MS);
    const d = await drain({ syncToken: checkpoint });
    propertyOnly = { updated: true, polls: attempt, appeared: d.ok && entryFor(d.entries, A).length > 0, ownEntries: d.ok ? entryFor(d.entries, A) : undefined };
    if (propertyOnly.appeared) {
      checkpoint = d.checkpoint ?? checkpoint;
      break;
    }
  }
  out('observation: delta after changing only the calendar description of A', propertyOnly);

  // 7. Two more changes (rename A's entry, create B), then a delta one entry per page: the same
  // syncToken is re-sent with each pageToken, and only the last page carries the new checkpoint.
  const rename = await call('update_calendar_entry', { calendarId: A, summaryOverride: `renamed-${run}` }, { quiet: true });
  check('update_calendar_entry renamed A', rename.ok, rename.ok ? undefined : rename.text);
  const b = await call('create_calendar', { summary: `prove-414-${run}-B` }, { quiet: true });
  if (!b.ok) throw new Error(`create_calendar B failed: ${b.text}`);
  const B = b.data.id;
  created.push(B);
  labels.set(B, '[calendar B]');
  out('created', { id: B, summary: b.data.summary });
  const paged = await deltaUntil(
    'paginated delta (maxResults 1) after renaming A and creating B',
    checkpoint,
    { maxResults: 1 },
    (es) => entryFor(es, A).some((e) => e.summaryOverride === `renamed-${run}`) && entryFor(es, B).length > 0,
  );
  check('paginated delta holds both changes', paged.ok);
  check('paginated delta spans more than one page', paged.ok && paged.pages.length > 1, { pages: paged.pages.length });
  check('every page of it re-sent the same syncToken', paged.ok && paged.pages.every((p) => p.sent.syncToken === checkpoint));
  check('every page after the first sent the previous page token', paged.ok && paged.pages.slice(1).every((p) => p.sent.pageToken !== undefined));
  check('only its last page carries nextSyncToken', paged.ok && onlyLastPageCheckpoints(paged.pages), tokenShape(paged.pages));
  check('A still reads as hidden in it', paged.ok && entryFor(paged.entries, A).every((e) => e.hidden === true));
  checkpoint = paged.checkpoint ?? checkpoint;

  // 8. Delete both calendars; the delta reports both entries as removed.
  for (const id of [A, B]) {
    const d = await call('delete_calendar', { calendarId: id }, { quiet: true });
    check(`delete_calendar ${labels.get(id)}`, d.ok, d.ok ? undefined : d.text);
    if (d.ok) deleted.add(id);
  }
  const sawRemoved = await deltaUntil('delta after deleting A and B', checkpoint, {}, (es) =>
    [A, B].every((id) => entryFor(es, id).some((e) => e.deleted === true)),
  );
  check('delta without showDeleted returns both removed entries, deleted: true', sawRemoved.ok);
  checkpoint = sawRemoved.checkpoint ?? checkpoint;
  const listedAfter = await drain({ showHidden: true });
  check('A and B are gone from the calendar list, hidden entries included', listedAfter.ok && [A, B].every((id) => entryFor(listedAfter.entries, id).length === 0), {
    entries: listedAfter.entries.length,
  });
  const withDeleted = await drain({ showHidden: true, showDeleted: true });
  check('a read without syncToken and with showDeleted true lists both as deleted: true', withDeleted.ok && [A, B].every((id) => entryFor(withDeleted.entries, id).some((e) => e.deleted === true)));
  // An observation, not a check: Google purges a deleted calendar asynchronously, so
  // calendars.get can keep answering by ID for a while (run 1 of this pass assumed otherwise).
  for (const id of [A, B]) {
    const g = await call('get_calendar', { calendarId: id }, { quiet: true });
    out(`observation: get_calendar ${labels.get(id)} right after its deletion`, g.ok ? { stillAnswers: true, summary: g.data.summary } : { stillAnswers: false, text: g.text });
  }

  // 9. Nothing left to report.
  const settled = await drain({ syncToken: checkpoint }, { quiet: false });
  check('delta after the removals holds none of the pass\'s entries and yields a checkpoint', settled.ok && settled.checkpoint !== undefined && settled.entries.every((e) => !mine().has(e.id)));
  checkpoint = settled.checkpoint ?? checkpoint;

  // 10. The refusals, over the wire, with a real token.
  for (const conflict of [
    { minAccessRole: 'reader' },
    { showOwnOrganizationOnly: true },
    { showOwnOrganizationOnly: false },
    { showDeleted: false },
    { showHidden: false },
  ]) {
    const r = await call('list_calendar_entries', { syncToken: checkpoint, ...conflict }, { quiet: true });
    const field = Object.keys(conflict)[0];
    check(`the server refuses syncToken with ${JSON.stringify(conflict)}`, !r.ok && r.text.includes(`at ${field}`), r.text);
  }
  const explicitTrue = await drain({ syncToken: checkpoint, showDeleted: true, showHidden: true });
  check('syncToken with showDeleted true and showHidden true is accepted, by the server and by Google', explicitTrue.ok, explicitTrue.text);

  // 11. A token Google never issued, through the tool.
  const bogus = await call('list_calendar_entries', { syncToken: 'not-a-token-google-issued' }, { quiet: true });
  out('observation: syncToken Google never issued, through the tool', { isError: !bogus.ok, text: bogus.text });

  // 12. What Google itself answers for the refused combinations: calendarList.list called
  // directly with the same account, no input schema in the way. All reads.
  const require = createRequire(path.join(root, 'package.json'));
  const { calendar } = require('@googleapis/calendar');
  const { authorizedClient } = await load('dist/auth/oauth.js');
  const google = calendar({ version: 'v3', auth: await authorizedClient(process.env.GOOGLE_MCP_ACCOUNT) });
  const direct = async (params) => {
    try {
      const { status, data } = await google.calendarList.list(params);
      return { status, items: (data.items ?? []).length, nextSyncToken: data.nextSyncToken !== undefined };
    } catch (error) {
      return { status: error.status ?? error.code, message: error.message, reason: error.errors?.[0]?.reason };
    }
  };
  const fresh = (await google.calendarList.list({})).data;
  let directToken = fresh.nextSyncToken;
  for (let page = fresh.nextPageToken; directToken === undefined && page; ) {
    const next = (await google.calendarList.list({ pageToken: page })).data;
    directToken = next.nextSyncToken;
    page = next.nextPageToken;
  }
  for (const extra of [
    {},
    { showDeleted: true, showHidden: true },
    { minAccessRole: 'reader' },
    { showOwnOrganizationOnly: true },
    { showOwnOrganizationOnly: false },
    { showDeleted: false },
    { showHidden: false },
  ]) {
    out('Google, called directly', { sent: { syncToken: directToken, ...extra }, answer: await direct({ syncToken: directToken, ...extra }) });
  }
  out('Google, called directly', { sent: { syncToken: 'not-a-token-google-issued' }, answer: await direct({ syncToken: 'not-a-token-google-issued' }) });
} catch (error) {
  failures.push(`threw: ${error.message}`);
  out('THREW', error.message);
} finally {
  // Remove anything the pass created and has not yet deleted, then compare the account.
  for (const id of created) {
    if (deleted.has(id)) continue;
    const d = await call('delete_calendar', { calendarId: id }, { quiet: true });
    out('cleanup delete_calendar', { id, ok: d.ok, text: d.ok ? undefined : d.text });
  }
  if (before?.ok) {
    const after = await drain({ showHidden: true });
    const same = after.ok && JSON.stringify(idSet(after.entries)) === JSON.stringify(idSet(before.entries));
    check('the calendar list (hidden entries included) holds the same calendars as before the pass', same, {
      before: before.entries.length,
      after: after.ok ? after.entries.length : after.text,
    });
  }
  await client.close();
}
console.log(JSON.stringify(['result', { run, failures }]));
process.exit(failures.length === 0 ? 0 : 1);
