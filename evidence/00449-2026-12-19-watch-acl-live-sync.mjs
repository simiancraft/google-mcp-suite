// Live pairwise pass for watch_acl_rules (and stop_channel on its channels) over the built stdio server.
// This is 00449-2026-12-19-watch-acl-live.mjs with one addition: after every sharing change it reads
// list_acl_rules from the saved syncToken, which is the follow-up read the documentation names.
// Everything it touches it creates: a temporary secondary calendar, one public sharing rule on it,
// and two notification channels. It stops both channels, removes the rule, and deletes the calendar.
// No user or group is ever granted access, so no sharing email can be sent.
//
// usage: node watch-acl-live.mjs <repo-root> <public-https-address> <receiver-hits.jsonl>
// env:   GOOGLE_MCP_ACCOUNT (the test account label)
//        SETTLE_MS (optional; pause between channel A's sync callback and the first change; default 0)
//        GAP_MS (optional; pause between a callback and the next change; default 3000)
//        READBACK_POLLS (optional; 3 s polls of get_calendar after delete_calendar; default 10)
//
// A single notification can go missing (seen on events channels), so a missed delivery for one
// change is recorded as an observation and does not fail the pass; the pass fails when no sharing
// change at all produces a correlated callback, or when a stopped channel is heard from again.
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [root, address, hitsFile] = process.argv.slice(2);
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);

const token = `proof430-${randomBytes(12).toString('hex')}`; // correlation token; never printed
const redact = (v) =>
  JSON.parse(
    JSON.stringify(v)
      .replaceAll(token, '[correlation token redacted]')
      .replace(/for project '\d+'/g, "for project '[project number redacted]'")
      .replace(/[A-Za-z0-9._%+-]+(?:@|%40)(?!group\.calendar\.google\.com)[A-Za-z0-9.-]+\.[a-z]{2,}/g, '[email redacted]'),
  );
const out = (label, value) => console.log(JSON.stringify(redact([new Date().toISOString(), label, value])));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, pass, detail) => {
  out(pass ? 'check ok' : 'CHECK FAILED', detail === undefined ? name : { name, detail });
  if (!pass) failures.push(name);
};
const observe = (name, value) => out('observation', { name, value });

const transport = new StdioClientTransport({
  command: 'node',
  args: [`${root}/dist/calendar/index.js`],
  env: { ...process.env },
});
const client = new Client({ name: 'proof-430-live', version: '0' });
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
const waitForHit = async (label, channelId, state, timeoutMs) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const all = hits();
    const i = all.findIndex((h, idx) => !seen.has(idx) && h.headers['x-goog-channel-id'] === channelId && h.headers['x-goog-resource-state'] === state);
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

const A = randomUUID();
const B = randomUUID();
const RULE = 'default'; // the public scope's rule id; the only rule this pass ever adds
let calendarId;
let chanA;
let chanB;
let stoppedA = false;
let stoppedB = false;
let ruleAdded = false;
let ruleRemoved = false;
const gapMs = Number(process.env.GAP_MS ?? 3000);
let sync; // the saved acl.list sync token (opaque, and useless once the temporary calendar is deleted, so it is printed)
let publicRole; // the public rule's role after the latest change; 'none' once removed
const keepSync = (data) => {
  if (data?.nextSyncToken) sync = data.nextSyncToken;
};
// The follow-up read: list_acl_rules from the saved syncToken returns only the rules changed since.
const readChanges = async (label, expected) => {
  const r = await call('list_acl_rules', { calendarId, syncToken: sync });
  const got = (r.data?.rules ?? []).map((x) => `${x.id}=${x.role}`).sort();
  check(`${label}: list_acl_rules from the saved syncToken returns exactly ${JSON.stringify(expected)}`, r.ok && JSON.stringify(got) === JSON.stringify(expected), { got });
  // With rules returned the token must advance; with none, Google hands the same token back (seen in run 1).
  const advanced = r.data?.nextSyncToken !== sync;
  check(`${label}: that read returns a nextSyncToken (${expected.length > 0 ? 'advanced' : 'unchanged'}) and no nextPageToken`, r.ok && typeof r.data?.nextSyncToken === 'string' && advanced === expected.length > 0 && r.data.nextPageToken === undefined);
  keepSync(r.data);
};

// One sharing change on the temporary calendar. Alternates the public rule's role after it exists.
let changeNo = 0;
const changeSharing = async () => {
  changeNo += 1;
  if (!ruleAdded) {
    const r = await call('add_acl_rule', { calendarId, role: 'freeBusyReader', scope: { type: 'default' }, sendNotifications: false });
    if (!r.ok) throw new Error('add_acl_rule failed');
    ruleAdded = true;
    publicRole = 'freeBusyReader';
    return `#${changeNo} add_acl_rule (public, freeBusyReader)`;
  }
  const role = changeNo % 2 === 0 ? 'reader' : 'freeBusyReader';
  const r = await call('patch_acl_rule', { calendarId, ruleId: RULE, role, sendNotifications: false });
  if (!r.ok) throw new Error('patch_acl_rule failed');
  publicRole = role;
  return `#${changeNo} patch_acl_rule (public, role ${role})`;
};

try {
  // The served definitions: annotations, source metadata, and the advertised inputs.
  const listed = (await client.listTools()).tools;
  for (const name of ['watch_acl_rules', 'stop_channel']) {
    const t = listed.find((x) => x.name === name);
    out(`tools/list ${name}`, {
      annotations: t?.annotations,
      _meta: t?._meta,
      required: t?.inputSchema?.required,
      properties: Object.keys(t?.inputSchema?.properties ?? {}),
      additionalProperties: t?.inputSchema?.additionalProperties,
      addressSchema: t?.inputSchema?.properties?.address && { ...t.inputSchema.properties.address, description: undefined },
    });
  }
  out('tools/list count', listed.length);

  // Antecedent: a temporary secondary calendar, so no existing calendar is watched or changed.
  const cal = await call('create_calendar', { summary: `proof-430 sharing watch ${new Date().toISOString()}` });
  if (!cal.ok) throw new Error('create_calendar failed');
  calendarId = cal.data.id;
  const createdAt = Date.now();
  const before = await call('list_acl_rules', { calendarId });
  check('full list_acl_rules read returns a nextSyncToken to save', typeof before.data?.nextSyncToken === 'string');
  keepSync(before.data);
  const rulesBefore = (before.data?.rules ?? before.data?.items ?? []).map((r) => `${r.id}=${r.role}`).sort();

  // Channel A: token and a short ttl.
  const ttl = 1800;
  const sentAt = Date.now();
  const wa = await call('watch_acl_rules', { calendarId, channelId: A, address, token, ttl });
  if (!wa.ok) throw new Error('watch_acl_rules (A) failed');
  chanA = wa.data;
  check('A: returned id is the channelId sent', chanA.id === A);
  check('A: resourceId returned, non-empty', typeof chanA.resourceId === 'string' && chanA.resourceId.length > 0);
  const uriA = chanA.resourceUri ?? '';
  check('A: resourceUri names the watched calendar and its acl collection', (uriA.includes(encodeURIComponent(calendarId)) || uriA.includes(calendarId)) && /\/acl(\?|$)/.test(uriA), uriA);
  check('A: token echoed in the response', chanA.token === token);
  const lifeA = Math.round((Number(chanA.expiration) - sentAt) / 1000);
  check(`A: expiration honors ttl ${ttl}s (within 60s)`, Math.abs(lifeA - ttl) <= 60, { expiration: chanA.expiration, secondsFromRequest: lifeA });

  const syncA = await waitForHit('A sync', A, 'sync', 60_000);
  check('A: sync callback received', !!syncA);
  check('A: sync carries the token sent', syncA?.headers['x-goog-channel-token'] === token);
  check('A: sync carries the returned resourceId', syncA?.headers['x-goog-resource-id'] === chanA.resourceId);
  check('A: sync is a POST with no body', syncA?.method === 'POST' && syncA?.bodyBytes === 0);

  // Sharing changes on the watched calendar; each should produce a correlated `exists` callback.
  const settleMs = Number(process.env.SETTLE_MS ?? 0);
  out('settle before the first change (ms)', settleMs);
  await sleep(settleMs);
  const deliveredA = [];
  for (let i = 0; i < 4 && (i < 2 || deliveredA.length === 0); i++) {
    if (i > 0) {
      out('gap between a callback and the next change (ms)', gapMs);
      await sleep(gapMs);
    }
    if (i === 0) observe('temporary calendar age at the first change, seconds', Math.round((Date.now() - createdAt) / 1000));
    const what = await changeSharing();
    out('change', `${what} (channel A live)`);
    const hit = await waitForHit(`A exists (after change ${what})`, A, 'exists', 90_000);
    observe(`A: change ${what} produced an exists callback within 90s`, !!hit);
    if (hit) deliveredA.push(hit);
    await readChanges(hit ? `after the notification for change ${what}` : `after change ${what} (no notification)`, [`${RULE}=${publicRole}`]);
  }
  check('A: at least one sharing change produced an exists callback', deliveredA.length > 0, { changesMade: changeNo, delivered: deliveredA.length });
  check('A: every exists callback carries the token sent', deliveredA.length > 0 && deliveredA.every((h) => h.headers['x-goog-channel-token'] === token));
  check('A: every exists callback carries the returned resourceId', deliveredA.length > 0 && deliveredA.every((h) => h.headers['x-goog-resource-id'] === chanA.resourceId));
  check('A: every exists callback is a POST with no body', deliveredA.length > 0 && deliveredA.every((h) => h.method === 'POST' && h.bodyBytes === 0));

  // What the description tells the caller to do after a notification: read the rules again.
  const reread = await call('list_acl_rules', { calendarId });
  check('full list_acl_rules read after the notifications shows the public rule', (reread.data?.rules ?? []).some((r) => r.id === RULE && r.role === publicRole));
  // Nothing changed since the last incremental read, so the saved token returns no rules.
  await readChanges('with no change since the last read', []);

  // Probe: what Google does when a live channel ID is sent again.
  const dup = await call('watch_acl_rules', { calendarId, channelId: A, address, token, ttl });
  out('probe: repeated channelId on a live channel', dup.ok ? 'accepted' : 'refused');

  // Channel B: no token, no ttl. Also the positive control for A's stop.
  const sentB = Date.now();
  const wb = await call('watch_acl_rules', { calendarId, channelId: B, address });
  if (!wb.ok) throw new Error('watch_acl_rules (B) failed');
  chanB = wb.data;
  check('B: returned id is the channelId sent', chanB.id === B);
  check('B: no token in the response', chanB.token === undefined);
  observe('B: lifetime with no ttl, seconds from the request', Math.round((Number(chanB.expiration) - sentB) / 1000));
  observe('B: resourceId equals A resourceId (same watched resource)', chanB.resourceId === chanA.resourceId);
  const syncB = await waitForHit('B sync', B, 'sync', 60_000);
  check('B: sync callback received', !!syncB);
  check('B: token header absent when no token was sent', !!syncB && syncB.headers['x-goog-channel-token'] === undefined);

  // Stop A with the returned id and resourceId.
  await sleep(Math.max(5000, gapMs)); // let any in-flight A delivery land before the stop
  const sa = await call('stop_channel', { channelId: chanA.id, resourceId: chanA.resourceId });
  check('stop_channel (A) succeeded and confirms both IDs', sa.ok && sa.data.channelId === chanA.id && sa.data.resourceId === chanA.resourceId);
  stoppedA = sa.ok;
  const stopAAt = new Date().toISOString();
  await sleep(3000);

  // The same calendar's sharing changes again: B (still open) must hear it; A (stopped) must not.
  let controlB;
  for (let i = 0; i < 3 && !controlB; i++) {
    if (i > 0) await sleep(gapMs);
    const what = await changeSharing();
    out('change', `${what} (channel A stopped, channel B live)`);
    controlB = await waitForHit(`B exists (after change ${what})`, B, 'exists', 90_000);
    observe(`B: change ${what} produced an exists callback within 90s`, !!controlB);
    await readChanges(controlB ? `after the notification on B for change ${what}` : `after change ${what} (no notification on B)`, [`${RULE}=${publicRole}`]);
  }
  check('B: a sharing change after A was stopped did notify the open channel (control)', !!controlB);
  await sleep(45_000);
  const lateA = hitsSince(A, stopAAt);
  out('callbacks for A since its stop', { since: stopAAt, count: lateA.length, hits: lateA.map(view) });
  check('A: no callback after stop_channel, 45s past the control delivery', lateA.length === 0);

  // Stop B, change again (remove the rule this pass added), and confirm silence on both.
  const sb = await call('stop_channel', { channelId: chanB.id, resourceId: chanB.resourceId });
  check('stop_channel (B) succeeded and confirms both IDs', sb.ok && sb.data.channelId === chanB.id && sb.data.resourceId === chanB.resourceId);
  stoppedB = sb.ok;
  const stopBAt = new Date().toISOString();
  await sleep(3000);
  const del = await call('delete_acl_rule', { calendarId, ruleId: RULE });
  ruleRemoved = del.ok;
  out('change', `delete_acl_rule (both channels stopped): ${del.ok ? 'removed' : del.text}`);
  await readChanges('after delete_acl_rule (a revoked rule reads as role none)', [`${RULE}=none`]);
  await sleep(60_000);
  const late = [...hitsSince(A, stopAAt), ...hitsSince(B, stopBAt)];
  out('callbacks for A or B since their stops', { count: late.length, hits: late.map(view) });
  check('no callback on either stopped channel 60s after a further change', late.length === 0);

  // Probe: stopping an already stopped channel.
  const again = await call('stop_channel', { channelId: chanA.id, resourceId: chanA.resourceId });
  out('probe: second stop_channel on a stopped channel', again.ok ? 'accepted' : 'refused');

  // The calendar's sharing is back to what it was when it was created.
  const after = await call('list_acl_rules', { calendarId });
  const rulesAfter = (after.data?.rules ?? after.data?.items ?? []).map((r) => `${r.id}=${r.role}`).sort();
  check('sharing rules equal the rules before the pass', JSON.stringify(rulesAfter) === JSON.stringify(rulesBefore), { before: rulesBefore, after: rulesAfter });
} catch (error) {
  out('ABORTED', String(error?.message ?? error));
  failures.push('aborted');
} finally {
  // Leave nothing behind, whatever happened above.
  if (chanA && !stoppedA) out('cleanup stop A', (await call('stop_channel', { channelId: chanA.id, resourceId: chanA.resourceId })).ok);
  if (chanB && !stoppedB) out('cleanup stop B', (await call('stop_channel', { channelId: chanB.id, resourceId: chanB.resourceId })).ok);
  if (calendarId && ruleAdded && !ruleRemoved) out('cleanup delete rule', (await call('delete_acl_rule', { calendarId, ruleId: RULE })).ok);
  if (calendarId) {
    const d = await call('delete_calendar', { calendarId });
    check('delete_calendar removed the temporary calendar', d.ok);
    let gone = false;
    for (let i = 0; i < Number(process.env.READBACK_POLLS ?? 10) && !gone; i++) {
      await sleep(3000);
      const g = await call('get_calendar', { calendarId }, { quiet: true });
      gone = !g.ok && /not found|404/i.test(g.text ?? '');
      out('get_calendar after delete', g.ok ? 'still readable' : g.text);
    }
    check('temporary calendar reads as not found', gone);
  }
  const total = hits();
  out('receiver totals', {
    A: total.filter((h) => h.headers['x-goog-channel-id'] === A).map((h) => `${h.headers['x-goog-message-number']}:${h.headers['x-goog-resource-state']}`),
    B: total.filter((h) => h.headers['x-goog-channel-id'] === B).map((h) => `${h.headers['x-goog-message-number']}:${h.headers['x-goog-resource-state']}`),
  });
  out('verdict', failures.length === 0 ? 'PASS' : { FAIL: failures });
  await client.close();
}
process.exit(failures.length === 0 ? 0 : 1);
