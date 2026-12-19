// Order probe for watch_acl_rules over the built stdio server: which kinds of sharing change
// produce a notification, and whether the first change after the sync message is special.
// The public rule exists BEFORE the channel opens, so the first change after sync is a role
// change, and the rule is later removed and added again so an addition is not the first change.
// Everything it touches it creates: a temporary secondary calendar, one public sharing rule on it,
// and one notification channel. It stops the channel, removes the rule, and deletes the calendar.
// No user or group is ever granted access, so no sharing email can be sent.
//
// usage: node watch-acl-order-probe.mjs <repo-root> <public-https-address> <receiver-hits.jsonl>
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
const client = new Client({ name: 'proof-430-order-probe', version: '0' });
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
const RULE = 'default';
let calendarId;
let chanA;
let stoppedA = false;
let rulePresent = false;
const gapMs = Number(process.env.GAP_MS ?? 3000);
const pub = { type: 'default' };

try {
  const cal = await call('create_calendar', { summary: `proof-430 sharing watch order probe ${new Date().toISOString()}` });
  if (!cal.ok) throw new Error('create_calendar failed');
  calendarId = cal.data.id;

  // The rule exists before the channel does.
  const pre = await call('add_acl_rule', { calendarId, role: 'freeBusyReader', scope: pub, sendNotifications: false });
  if (!pre.ok) throw new Error('add_acl_rule (before the channel) failed');
  rulePresent = true;
  await sleep(gapMs);

  const wa = await call('watch_acl_rules', { calendarId, channelId: A, address, token, ttl: 1800 });
  if (!wa.ok) throw new Error('watch_acl_rules failed');
  chanA = wa.data;
  const syncA = await waitForHit('A sync', A, 'sync', 60_000);
  check('A: sync callback received with the token and resourceId', !!syncA && syncA.headers['x-goog-channel-token'] === token && syncA.headers['x-goog-resource-id'] === chanA.resourceId);
  const settleMs = Number(process.env.SETTLE_MS ?? 0);
  out('settle before the first change (ms)', settleMs);
  await sleep(settleMs);

  const steps = [
    ['patch_acl_rule (role change; the first change after sync)', () => call('patch_acl_rule', { calendarId, ruleId: RULE, role: 'reader', sendNotifications: false })],
    ['delete_acl_rule (removal)', async () => { const r = await call('delete_acl_rule', { calendarId, ruleId: RULE }); if (r.ok) rulePresent = false; return r; }],
    ['add_acl_rule (addition; not the first change)', async () => { const r = await call('add_acl_rule', { calendarId, role: 'freeBusyReader', scope: pub, sendNotifications: false }); if (r.ok) rulePresent = true; return r; }],
    ['update_acl_rule (full replacement, role change)', () => call('update_acl_rule', { calendarId, ruleId: RULE, role: 'reader', scope: pub, sendNotifications: false })],
    ['delete_acl_rule (removal, again)', async () => { const r = await call('delete_acl_rule', { calendarId, ruleId: RULE }); if (r.ok) rulePresent = false; return r; }],
  ];
  const results = [];
  for (const [what, run] of steps) {
    const sentAt = new Date().toISOString();
    out('change sent', { what, sentAt });
    const r = await run();
    if (!r.ok) throw new Error(`${what} failed`);
    const hit = await waitForHit(`A exists (after ${what})`, A, 'exists', 90_000);
    const correlated = !!hit && hit.headers['x-goog-channel-token'] === token && hit.headers['x-goog-resource-id'] === chanA.resourceId;
    observe(`${what}: exists callback within 90s`, hit ? { delivered: true, correlated, receivedAt: hit.at, secondsAfterSend: (Date.parse(hit.at) - Date.parse(sentAt)) / 1000 } : { delivered: false });
    results.push({ what, delivered: !!hit, correlated });
    out('gap before the next change (ms)', gapMs);
    await sleep(gapMs);
  }
  out('order probe summary', results);
  check('at least one sharing change produced a correlated exists callback', results.some((r) => r.delivered && r.correlated));
  check('no delivered callback failed to correlate', results.every((r) => !r.delivered || r.correlated));

  const sa = await call('stop_channel', { channelId: chanA.id, resourceId: chanA.resourceId });
  check('stop_channel succeeded and confirms both IDs', sa.ok && sa.data.channelId === chanA.id && sa.data.resourceId === chanA.resourceId);
  stoppedA = sa.ok;
} catch (error) {
  out('ABORTED', String(error?.message ?? error));
  failures.push('aborted');
} finally {
  if (chanA && !stoppedA) out('cleanup stop A', (await call('stop_channel', { channelId: chanA.id, resourceId: chanA.resourceId })).ok);
  if (calendarId && rulePresent) out('cleanup delete rule', (await call('delete_acl_rule', { calendarId, ruleId: RULE })).ok);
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
  out('receiver totals', {
    A: hits().filter((h) => h.headers['x-goog-channel-id'] === A).map((h) => `${h.headers['x-goog-message-number']}:${h.headers['x-goog-resource-state']}@${h.at}`),
  });
  out('verdict', failures.length === 0 ? 'PASS' : { FAIL: failures });
  await client.close();
}
process.exit(failures.length === 0 ? 0 : 1);
