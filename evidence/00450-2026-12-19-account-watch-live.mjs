// Live pairwise pass for watch_calendar_entries and watch_settings over the built stdio server.
// Everything it changes it creates: notification channels (all stopped before it exits) and one
// temporary secondary calendar (deleted before it exits). No existing calendar-list entry and no
// setting is changed; settings cannot be written through the Calendar API at all.
//
// usage: node live.mjs <repo-root> <public-https-address> <receiver-hits.jsonl>
// env:   GOOGLE_MCP_ACCOUNT (the test account label)
//        SETTLE_MS (pause after the sync callbacks, before the first change; default 20000)
//        GAP_MS (pause between changes; default 20000)
//        READBACK_POLLS (3 s polls of get_calendar after delete_calendar; default 60)
//        DRAIN_MS (pause after a stop_channel before the next change; default 20000)
//
// Changed after run 1 (kept as 00450-2026-12-19-account-watch-live-run1.mjs), two driver corrections:
//   1. waitForHit takes a `since` time, so a callback from an earlier change cannot satisfy a later wait;
//   2. the minAccessRole probes wait for their sync callback before stop_channel.
// Changed after runs 2 and 3 (kept as 00450-2026-12-19-account-watch-live-run2-3.mjs), one more:
//   3. a drain window (DRAIN_MS, default 20000) follows each stop before the next change, and the
//      silence checks count callbacks received after the drain. Run 2 showed why: another pass on
//      the same account changed the calendar list about one second before L-B and L-C were stopped,
//      and Google delivered that notification about five seconds after the stops. Callbacks received
//      inside a drain window are printed with the change time their message number implies.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [root, address, hitsFile] = process.argv.slice(2);
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);

const SETTLE_MS = Number(process.env.SETTLE_MS ?? 20_000);
const GAP_MS = Number(process.env.GAP_MS ?? 20_000);
const READBACK_POLLS = Number(process.env.READBACK_POLLS ?? 60);
const DRAIN_MS = Number(process.env.DRAIN_MS ?? 20_000);
const MARK = 'proof-431';
const tunnelHost = new URL(address).host;
const token = `proof431-${randomBytes(12).toString('hex')}`; // correlation token; never printed
const redact = (v) =>
  JSON.parse(
    JSON.stringify(v)
      .replaceAll(token, '[correlation token redacted]')
      .replaceAll(tunnelHost, '[temporary tunnel host]')
      .replace(/for project '\d+'/g, "for project '[project number redacted]'")
      .replace(/[A-Za-z0-9._%+-]+(?:@|%40)(?!group\.calendar\.google\.com)[A-Za-z0-9.-]+\.[a-z]{2,}/g, '[email redacted]'),
  );
const out = (label, value) => console.log(JSON.stringify(redact([new Date().toISOString(), label, value])));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const failures = [];
const check = (name, pass, detail) => {
  out(pass ? 'check ok' : 'CHECK FAILED', detail === undefined ? name : { name, detail });
  if (!pass) failures.push(name);
};

const transport = new StdioClientTransport({ command: 'node', args: [`${root}/dist/calendar/index.js`], env: { ...process.env } });
const client = new Client({ name: 'proof-431-live', version: '0' });
await client.connect(transport);

const call = async (name, args, { quiet = false } = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const result = r.isError ? { isError: true, text: r.content?.[0]?.text } : r.structuredContent;
  if (!quiet) out(`call ${name}`, { input: args, result });
  return { ok: r.isError !== true, data: r.structuredContent, text: r.content?.[0]?.text };
};

// Receiver hits: one JSON line per request the public address received.
const hits = () =>
  readFileSync(hitsFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((h) => h.headers['x-goog-channel-id']);
const view = (h) => ({
  receivedAt: h.at,
  method: h.method,
  bodyBytes: h.bodyBytes,
  channelId: h.headers['x-goog-channel-id'],
  tokenHeader:
    h.headers['x-goog-channel-token'] === undefined
      ? 'absent'
      : h.headers['x-goog-channel-token'] === token
        ? 'matches the token sent'
        : 'DOES NOT MATCH',
  resourceId: h.headers['x-goog-resource-id'],
  resourceState: h.headers['x-goog-resource-state'],
  resourceUri: h.headers['x-goog-resource-uri'],
  messageNumber: h.headers['x-goog-message-number'],
  channelExpiration: h.headers['x-goog-channel-expiration'],
  userAgent: h.headers['user-agent'],
});
const seen = new Set();
const waitForHit = async (label, channelId, state, timeoutMs, sinceIso = '') => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const all = hits();
    // Only a callback received after `sinceIso` counts, so an earlier change's callback cannot stand in.
    const i = all.findIndex((h, idx) => !seen.has(idx) && h.at > sinceIso && h.headers['x-goog-channel-id'] === channelId && h.headers['x-goog-resource-state'] === state);
    if (i >= 0) {
      seen.add(i);
      out(`callback ${label}`, { waitedMs: Date.now() - started, ...view(all[i]) });
      return all[i];
    }
    await sleep(500);
  }
  out(`callback ${label}`, { waitedMs: timeoutMs, received: false });
  return undefined;
};
const hitsSince = (channelId, sinceIso) => hits().filter((h) => h.headers['x-goog-channel-id'] === channelId && h.at > sinceIso);
// X-Goog-Message-Number tracks milliseconds since the channel opened (about 1000 per second across
// every callback in runs 1 to 3), so sync time + message number estimates when the change was made.
const impliedChangeAt = (ch, h) => {
  const sync = hits().find((x) => x.headers['x-goog-channel-id'] === ch.id && x.headers['x-goog-resource-state'] === 'sync');
  return sync ? new Date(Date.parse(sync.at) + Number(h.headers['x-goog-message-number'])).toISOString() : 'unknown';
};
// After a stop: wait DRAIN_MS, print whatever arrived meanwhile, and return the time silence is counted from.
const drain = async (channels) => {
  await sleep(DRAIN_MS);
  const drainedAt = new Date().toISOString();
  for (const ch of channels) {
    const inFlight = hitsSince(ch.id, ch.stoppedAt);
    out(`drain: callbacks for ${ch.key} in the ${DRAIN_MS / 1000}s after its stop`, {
      stoppedAt: ch.stoppedAt,
      count: inFlight.length,
      hits: inFlight.map((h) => ({ receivedAt: h.at, state: h.headers['x-goog-resource-state'], messageNumber: h.headers['x-goog-message-number'], changeMadeAtPerMessageNumber: impliedChangeAt(ch, h) })),
    });
    ch.silentFrom = drainedAt;
  }
  return drainedAt;
};
const countsSince = (channels, sinceIso) => Object.fromEntries(Object.entries(channels).map(([k, id]) => [k, hitsSince(id, sinceIso).length]));

// Full calendar-list read (hidden and deleted included), returning the entries and the sync token.
const readList = async (syncToken) => {
  const entries = [];
  let pageToken;
  let nextSyncToken;
  do {
    const args = syncToken ? { syncToken } : { showHidden: true, showDeleted: true };
    if (pageToken) args.pageToken = pageToken;
    const r = await call('list_calendar_entries', args, { quiet: true });
    if (!r.ok) throw new Error(`list_calendar_entries failed: ${r.text}`);
    entries.push(...r.data.entries);
    pageToken = r.data.nextPageToken;
    nextSyncToken = r.data.nextSyncToken ?? nextSyncToken;
  } while (pageToken);
  return { entries, nextSyncToken };
};
// What changed on the calendar list since the saved sync token (the read a notification asks for).
let listSyncToken;
const readListChanges = async (label) => {
  const { entries, nextSyncToken } = await readList(listSyncToken);
  listSyncToken = nextSyncToken ?? listSyncToken;
  out(`list_calendar_entries since the saved syncToken (${label})`, entries.map((e) => ({ id: e.id, summary: (e.summary ?? '').startsWith(MARK) ? e.summary : '(not this pass)', colorId: e.colorId, hidden: e.hidden, deleted: e.deleted })));
  return entries;
};
const readSettingsDigest = async () => {
  const all = [];
  let pageToken;
  do {
    const r = await call('list_settings', pageToken ? { pageToken } : {}, { quiet: true });
    if (!r.ok) throw new Error(`list_settings failed: ${r.text}`);
    all.push(...r.data.settings);
    pageToken = r.data.nextPageToken;
  } while (pageToken);
  return { count: all.length, digest: sha(all.map((s) => `${s.id}=${s.value}`).sort().join('\n')) };
};
const listDigest = (entries) => ({
  live: entries.filter((e) => !e.deleted).length,
  digest: sha(entries.filter((e) => !e.deleted).map((e) => `${e.id}|${e.colorId}|${e.hidden === true}|${e.selected === true}|${e.summaryOverride ?? ''}`).sort().join('\n')),
});

// Channels this pass opens. Every one is stopped in the main flow or in `finally`.
const open = []; // { key, tool, id, resourceId, stopped }
const openChannel = async (key, tool, extra) => {
  const id = randomUUID();
  const sentAt = Date.now();
  const r = await call(tool, { channelId: id, address, ...extra });
  if (!r.ok) return { key, tool, id, failed: true, text: r.text };
  const ch = { key, tool, id, sentAt, data: r.data, resourceId: r.data.resourceId, stopped: false };
  open.push(ch);
  return ch;
};
const stop = async (ch) => {
  const r = await call('stop_channel', { channelId: ch.data.id, resourceId: ch.data.resourceId });
  ch.stopped = r.ok;
  ch.stoppedAt = new Date().toISOString();
  return r;
};
const life = (ch) => Math.round((Number(ch.data.expiration) - ch.sentAt) / 1000);
const syncChecks = async (ch, { tokenSent }) => {
  const k = ch.key;
  check(`${k}: returned id is the channelId sent`, ch.data.id === ch.id);
  check(`${k}: resourceId returned, non-empty`, typeof ch.resourceId === 'string' && ch.resourceId.length > 0);
  check(`${k}: token ${tokenSent ? 'echoed in' : 'absent from'} the response`, tokenSent ? ch.data.token === token : ch.data.token === undefined);
  const hit = await waitForHit(`${k} sync`, ch.id, 'sync', 60_000);
  check(`${k}: sync callback received`, !!hit);
  check(`${k}: sync carries the channel ID sent and the returned resourceId`, hit?.headers['x-goog-channel-id'] === ch.id && hit?.headers['x-goog-resource-id'] === ch.resourceId);
  check(`${k}: sync ${tokenSent ? 'carries the token sent' : 'has no token header'}`, tokenSent ? hit?.headers['x-goog-channel-token'] === token : !!hit && hit.headers['x-goog-channel-token'] === undefined);
  check(`${k}: sync is a POST with no body`, hit?.method === 'POST' && hit?.bodyBytes === 0);
  return hit;
};

let calendarId;
let calendarDeleted = false;
let color = 1;
const nextColorChange = async (label) => {
  color = (color % 20) + 1;
  const r = await call('update_calendar_entry', { calendarId, colorId: String(color) }, { quiet: true });
  out('change', `${label}: update_calendar_entry colorId ${color} on the temporary calendar: ${r.ok ? 'ok' : r.text}`);
  return r.ok;
};
// Make calendar-list changes until `exists` arrives on every channel in `expect`, at most `max` changes.
// A single change is not always delivered, so one miss is recorded and not treated as a failure.
const changeUntilDelivered = async (label, firstChange, expect, max = 4) => {
  const got = {};
  for (let n = 1; n <= max; n++) {
    const since = new Date().toISOString();
    if (n === 1) await firstChange();
    else await nextColorChange(`${label}, attempt ${n}`);
    for (const ch of expect) {
      if (got[ch.key]) continue;
      const hit = await waitForHit(`${ch.key} exists (${label}, change ${n})`, ch.id, 'exists', 45_000, since);
      if (hit) got[ch.key] = hit;
    }
    await readListChanges(`${label}, change ${n}`);
    out('deliveries for this change', { change: n, since, delivered: Object.fromEntries(expect.map((ch) => [ch.key, hitsSince(ch.id, since).length])) });
    if (expect.every((ch) => got[ch.key])) return { got, changes: n };
    await sleep(GAP_MS);
  }
  return { got, changes: max };
};

try {
  // The served definitions: annotations, source metadata, and input keys.
  const listed = (await client.listTools()).tools;
  for (const name of ['watch_calendar_entries', 'watch_settings']) {
    const t = listed.find((x) => x.name === name);
    out(`tools/list ${name}`, {
      annotations: t?.annotations,
      _meta: t?._meta,
      required: t?.inputSchema?.required,
      properties: Object.keys(t?.inputSchema?.properties ?? {}),
      additionalProperties: t?.inputSchema?.additionalProperties,
      minAccessRole: t?.inputSchema?.properties?.minAccessRole?.enum,
    });
  }
  out('tools/list count', listed.length);

  // Baseline: digests only, so the account's own data is not printed.
  const base = await readList();
  listSyncToken = base.nextSyncToken;
  const baseList = listDigest(base.entries);
  const baseSettings = await readSettingsDigest();
  out('baseline', { calendarList: baseList, settings: baseSettings, entriesFromAnEarlierPass: base.entries.filter((e) => !e.deleted && (e.summary ?? '').startsWith(MARK)).map((e) => e.id) });

  // --- Open the channels -------------------------------------------------------------------
  const ttl = 1800;
  const SA = await openChannel('S-A', 'watch_settings', { token, ttl });
  if (SA.failed) throw new Error(`watch_settings (S-A) failed: ${SA.text}`);
  const SB = await openChannel('S-B', 'watch_settings', {});
  if (SB.failed) throw new Error(`watch_settings (S-B) failed: ${SB.text}`);
  const LA = await openChannel('L-A', 'watch_calendar_entries', { token, ttl, minAccessRole: 'owner', showDeleted: true, showHidden: true });
  if (LA.failed) throw new Error(`watch_calendar_entries (L-A) failed: ${LA.text}`);
  const LB = await openChannel('L-B', 'watch_calendar_entries', {});
  if (LB.failed) throw new Error(`watch_calendar_entries (L-B) failed: ${LB.text}`);
  const LC = await openChannel('L-C', 'watch_calendar_entries', { ttl, showOwnOrganizationOnly: true });
  check('L-C: Google accepts showOwnOrganizationOnly on calendarList.watch', !LC.failed, LC.text);

  check('S-A: resourceUri is the settings collection', /\/calendar\/v3\/users\/me\/settings(\?|$)/.test(SA.data.resourceUri ?? ''), SA.data.resourceUri);
  check('L-A: resourceUri is the calendar list', /\/calendar\/v3\/users\/me\/calendarList(\?|$)/.test(LA.data.resourceUri ?? ''), LA.data.resourceUri);
  out('observation: resourceUri per channel (do the filters appear?)', { 'S-A': SA.data.resourceUri, 'S-B': SB.data.resourceUri, 'L-A': LA.data.resourceUri, 'L-B': LB.data.resourceUri, 'L-C': LC.data?.resourceUri });
  check(`S-A: expiration honors ttl ${ttl}s (within 60s)`, Math.abs(life(SA) - ttl) <= 60, { expiration: SA.data.expiration, secondsFromRequest: life(SA) });
  check(`L-A: expiration honors ttl ${ttl}s (within 60s)`, Math.abs(life(LA) - ttl) <= 60, { expiration: LA.data.expiration, secondsFromRequest: life(LA) });
  out('observation: lifetime with no ttl', { 'S-B': { expiration: SB.data.expiration, secondsFromRequest: life(SB) }, 'L-B': { expiration: LB.data.expiration, secondsFromRequest: life(LB) } });

  await syncChecks(SA, { tokenSent: true });
  await syncChecks(SB, { tokenSent: false });
  await syncChecks(LA, { tokenSent: true });
  await syncChecks(LB, { tokenSent: false });
  if (!LC.failed) await syncChecks(LC, { tokenSent: false });

  // Probe: what Google does when a live channel ID is sent again, on each operation.
  const dupL = await call('watch_calendar_entries', { channelId: LA.id, address, token, ttl });
  out('probe: repeated channelId on a live calendar-list channel', dupL.ok ? 'ACCEPTED' : 'refused');
  if (dupL.ok) open.push({ key: 'L-A-dup', tool: 'watch_calendar_entries', id: LA.id, data: dupL.data, resourceId: dupL.data.resourceId, stopped: false });
  const dupS = await call('watch_settings', { channelId: SA.id, address, token, ttl });
  out('probe: repeated channelId on a live settings channel', dupS.ok ? 'ACCEPTED' : 'refused');
  if (dupS.ok) open.push({ key: 'S-A-dup', tool: 'watch_settings', id: SA.id, data: dupS.data, resourceId: dupS.data.resourceId, stopped: false });

  // Probe: every other minAccessRole value the input accepts, opened, synced, and stopped.
  // (Run 1 stopped each probe without waiting; its sync POST then landed 35 to 100 ms after the stop.)
  for (const role of ['freeBusyReader', 'reader', 'writerWithoutPrivateAccess', 'writer']) {
    const p = await openChannel(`role-${role}`, 'watch_calendar_entries', { ttl: 600, minAccessRole: role });
    check(`Google accepts minAccessRole ${role} on calendarList.watch`, !p.failed, p.text);
    if (!p.failed) {
      const sync = await waitForHit(`role-${role} sync`, p.id, 'sync', 30_000);
      check(`role-${role}: sync callback received before the stop`, !!sync);
      const s = await stop(p);
      check(`stop_channel (role-${role}) succeeded`, s.ok);
    }
  }

  // --- A calendar-list change produces a correlated `exists` callback ---------------------------
  out('settle before the first change (ms)', SETTLE_MS);
  const settleFrom = new Date().toISOString();
  await sleep(SETTLE_MS);
  out('observation: `exists` callbacks during the settle window, before this pass changed anything', countsSince({ 'L-A': LA.id, 'L-B': LB.id, 'S-A': SA.id, 'S-B': SB.id }, settleFrom));
  await readListChanges('before the first change');

  const first = await changeUntilDelivered(
    'calendar list changed',
    async () => {
      const cal = await call('create_calendar', { summary: `${MARK} account watch channels ${new Date().toISOString()}` });
      if (!cal.ok) throw new Error('create_calendar failed');
      calendarId = cal.data.id;
      out('change', 'create_calendar: a new entry appears on the calendar list');
    },
    [LA, LB],
  );
  check('L-A: exists callback after a calendar-list change', !!first.got['L-A'], { changesMade: first.changes });
  check('L-A: exists carries the token sent and the returned resourceId', first.got['L-A']?.headers['x-goog-channel-token'] === token && first.got['L-A']?.headers['x-goog-resource-id'] === LA.resourceId);
  check('L-A: exists is a POST with no body', first.got['L-A']?.method === 'POST' && first.got['L-A']?.bodyBytes === 0);
  check('L-B: exists callback after a calendar-list change', !!first.got['L-B'], { changesMade: first.changes });
  check('L-B: exists carries the returned resourceId and no token header', first.got['L-B']?.headers['x-goog-resource-id'] === LB.resourceId && first.got['L-B'] && first.got['L-B'].headers['x-goog-channel-token'] === undefined);

  // Observation only: do the filters narrow notifications? L-A has showHidden true, L-B the default
  // (false), L-C showOwnOrganizationOnly true. Hide the temporary entry, change it while hidden, unhide.
  await sleep(GAP_MS);
  const lc = LC.failed ? {} : { 'L-C': LC.id };
  for (const [label, args] of [
    ['hide the entry', { hidden: true }],
    ['change the hidden entry', null],
    ['unhide the entry', { hidden: false }],
  ]) {
    const since = new Date().toISOString();
    if (args) {
      const r = await call('update_calendar_entry', { calendarId, ...args }, { quiet: true });
      out('change', `${label}: update_calendar_entry ${JSON.stringify(args)}: ${r.ok ? 'ok' : r.text}`);
    } else await nextColorChange(label);
    await sleep(Math.max(GAP_MS, 30_000));
    out(`observation: callbacks within ${Math.max(GAP_MS, 30_000) / 1000}s of "${label}"`, countsSince({ 'L-A (showHidden true)': LA.id, 'L-B (default)': LB.id, ...lc, 'S-A': SA.id, 'S-B': SB.id }, since));
    await readListChanges(label);
  }

  // --- stop_channel ends delivery on L-A; L-B, still open on the same list, is the control ---------
  const sa = await stop(LA);
  check('stop_channel (L-A) succeeded and confirms both IDs', sa.ok && sa.data.channelId === LA.data.id && sa.data.resourceId === LA.data.resourceId);
  await drain([LA]);
  const second = await changeUntilDelivered('L-A stopped, L-B live', () => nextColorChange('L-A stopped, L-B live'), [LB]);
  check('L-B: exists callback after a change made once L-A was stopped (the change did notify)', !!second.got['L-B'], { changesMade: second.changes });
  await sleep(45_000);
  const lateA = hitsSince(LA.id, LA.silentFrom);
  out('callbacks for L-A since the end of its drain window', { since: LA.silentFrom, count: lateA.length, hits: lateA.map(view) });
  check('L-A: no callback for a change made after stop_channel, 45s past the control delivery', lateA.length === 0);

  // Stop the remaining calendar-list channels, change the list again, and confirm silence on all.
  if (!LC.failed) {
    const sc = await stop(LC);
    check('stop_channel (L-C) succeeded', sc.ok);
  }
  const sb = await stop(LB);
  check('stop_channel (L-B) succeeded and confirms both IDs', sb.ok && sb.data.channelId === LB.data.id && sb.data.resourceId === LB.data.resourceId);
  await drain(LC.failed ? [LB] : [LC, LB]);
  const del = await call('delete_calendar', { calendarId });
  calendarDeleted = del.ok;
  check('delete_calendar removed the temporary calendar', del.ok);
  out('change', 'delete_calendar: the entry leaves the calendar list (every calendar-list channel stopped)');
  await sleep(60_000);
  const lateL = [LA, LB, ...(LC.failed ? [] : [LC])].flatMap((c) => hitsSince(c.id, c.silentFrom));
  out('callbacks for L-A, L-B, or L-C since the end of their drain windows', { count: lateL.length, hits: lateL.map(view) });
  check('no callback on any stopped calendar-list channel 60s after a further change (delete_calendar)', lateL.length === 0);
  const lateProbes = open.filter((c) => c.key.startsWith('role-')).flatMap((c) => hitsSince(c.id, c.stoppedAt));
  out('observation: callbacks for the stopped minAccessRole probes since their stops', { count: lateProbes.length, hits: lateProbes.map(view) });
  await readListChanges('after delete_calendar');

  // --- The settings channels: open through every change above ----------------------------------
  const all = hits();
  const states = (id) => all.filter((h) => h.headers['x-goog-channel-id'] === id).map((h) => `${h.headers['x-goog-message-number']}:${h.headers['x-goog-resource-state']}`);
  out('observation: everything the settings channels received while the calendar list changed', { 'S-A': states(SA.id), 'S-B': states(SB.id) });
  const ssa = await stop(SA);
  check('stop_channel (S-A) succeeded and confirms both IDs', ssa.ok && ssa.data.channelId === SA.data.id && ssa.data.resourceId === SA.data.resourceId);
  const ssb = await stop(SB);
  check('stop_channel (S-B) succeeded and confirms both IDs', ssb.ok && ssb.data.channelId === SB.data.id && ssb.data.resourceId === SB.data.resourceId);
  await sleep(20_000);
  const lateS = [...hitsSince(SA.id, SA.stoppedAt), ...hitsSince(SB.id, SB.stoppedAt)];
  out('callbacks for S-A or S-B since their stops', { count: lateS.length, hits: lateS.map(view) });
  check('no callback on either stopped settings channel in the 20s after', lateS.length === 0);

  // Probe: stopping an already stopped channel, one opened by each operation.
  const againL = await call('stop_channel', { channelId: LA.data.id, resourceId: LA.data.resourceId });
  check('a second stop_channel on L-A is refused (Google no longer knows the channel)', !againL.ok && /not found/i.test(againL.text ?? ''));
  const againS = await call('stop_channel', { channelId: SA.data.id, resourceId: SA.data.resourceId });
  check('a second stop_channel on S-A is refused (Google no longer knows the channel)', !againS.ok && /not found/i.test(againS.text ?? ''));

  const endSettings = await readSettingsDigest();
  check('settings read back unchanged (count and digest)', endSettings.count === baseSettings.count && endSettings.digest === baseSettings.digest, { before: baseSettings, after: endSettings });
} catch (error) {
  out('ABORTED', String(error?.message ?? error));
  failures.push('aborted');
} finally {
  // Leave nothing behind, whatever happened above.
  for (const ch of open) if (!ch.stopped) out(`cleanup stop ${ch.key}`, (await stop(ch)).ok);
  if (calendarId && !calendarDeleted) {
    const d = await call('delete_calendar', { calendarId });
    calendarDeleted = d.ok;
    check('cleanup: delete_calendar removed the temporary calendar', d.ok);
  }
  if (calendarId) {
    let gone = false;
    let polls = 0;
    for (; polls < READBACK_POLLS && !gone; polls++) {
      await sleep(3000);
      const g = await call('get_calendar', { calendarId }, { quiet: true });
      gone = !g.ok && /not found|404/i.test(g.text ?? '');
      if (gone || polls % 10 === 0) out('get_calendar after delete', g.ok ? 'still readable' : g.text);
    }
    check('temporary calendar reads as not found', gone, { polls });
    const end = await readList();
    const mine = end.entries.filter((e) => !e.deleted && (e.summary ?? '').startsWith(MARK)).map((e) => e.id);
    check('no calendar-list entry from this pass remains', !mine.includes(calendarId), { calendarId, entriesStillNamedForThisProof: mine });
    out('calendar list at the end', listDigest(end.entries));
  }
  check('every channel this pass opened was stopped', open.every((c) => c.stopped), open.map((c) => ({ key: c.key, tool: c.tool, id: c.id, resourceId: c.resourceId, stopped: c.stopped })));
  const total = hits();
  out('receiver totals by channel (messageNumber:state)', Object.fromEntries(open.map((c) => [`${c.key} ${c.id}`, total.filter((h) => h.headers['x-goog-channel-id'] === c.id).map((h) => `${h.headers['x-goog-message-number']}:${h.headers['x-goog-resource-state']}`)])));
  out('verdict', failures.length === 0 ? 'PASS' : { FAIL: failures });
  await client.close();
}
process.exit(failures.length === 0 ? 0 : 1);
