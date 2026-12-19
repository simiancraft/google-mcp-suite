// Live pairwise pass for watch_events and stop_channel over the built stdio server.
// Everything it touches it creates: a temporary secondary calendar, events on it, and
// two notification channels. It stops both channels and deletes the calendar.
//
// usage: node live.mjs <repo-root> <public-https-address> <receiver-hits.jsonl>
// env:   GOOGLE_MCP_ACCOUNT (the test account label)
//        SETTLE_MS (optional; pause between channel A's sync callback and the first change)
//        GAP_MS (optional; pause between a callback and the next change; default 3000)
//        READBACK_POLLS (optional; 3 s polls of get_calendar after delete_calendar; default 10)
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [root, address, hitsFile] = process.argv.slice(2);
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);

const token = `proof429-${randomBytes(12).toString('hex')}`; // correlation token; never printed
const redact = (v) =>
  JSON.parse(
    JSON.stringify(v)
      .replaceAll(token, '[correlation token redacted]')
      .replace(/for project '\d+'/g, "for project '[project number redacted]'")
      .replace(/[A-Za-z0-9._%+-]+@(?!group\.calendar\.google\.com)[A-Za-z0-9.-]+\.[a-z]{2,}/g, '[email redacted]'),
  );
const out = (label, value) => console.log(JSON.stringify(redact([new Date().toISOString(), label, value])));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, pass, detail) => {
  out(pass ? 'check ok' : 'CHECK FAILED', detail === undefined ? name : { name, detail });
  if (!pass) failures.push(name);
};

const transport = new StdioClientTransport({
  command: 'node',
  args: [`${root}/dist/calendar/index.js`],
  env: { ...process.env },
});
const client = new Client({ name: 'proof-429-live', version: '0' });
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
let calendarId;
let chanA;
let chanB;
let stoppedA = false;
let stoppedB = false;

try {
  // The served definitions: annotations, source metadata, and the advertised address pattern.
  const listed = (await client.listTools()).tools;
  for (const name of ['watch_events', 'stop_channel']) {
    const t = listed.find((x) => x.name === name);
    out(`tools/list ${name}`, {
      annotations: t?.annotations,
      _meta: t?._meta,
      required: t?.inputSchema?.required,
      properties: Object.keys(t?.inputSchema?.properties ?? {}),
      addressSchema: t?.inputSchema?.properties?.address && { ...t.inputSchema.properties.address, description: undefined },
    });
  }
  out('tools/list count', listed.length);

  // Antecedent: a temporary secondary calendar, so no existing calendar is watched or changed.
  const cal = await call('create_calendar', { summary: `proof-429 watch channels ${new Date().toISOString()}` });
  if (!cal.ok) throw new Error('create_calendar failed');
  calendarId = cal.data.id;

  // Channel A: token and a short ttl.
  const ttl = 1800;
  const sentAt = Date.now();
  const wa = await call('watch_events', { calendarId, channelId: A, address, token, ttl });
  if (!wa.ok) throw new Error('watch_events (A) failed');
  chanA = wa.data;
  check('A: returned id is the channelId sent', chanA.id === A);
  check('A: resourceId returned, non-empty', typeof chanA.resourceId === 'string' && chanA.resourceId.length > 0);
  check('A: resourceUri names the watched calendar', (chanA.resourceUri ?? '').includes(encodeURIComponent(calendarId)) || (chanA.resourceUri ?? '').includes(calendarId), chanA.resourceUri);
  check('A: token echoed in the response', chanA.token === token);
  const lifeA = Math.round((Number(chanA.expiration) - sentAt) / 1000);
  check(`A: expiration honors ttl ${ttl}s (within 60s)`, Math.abs(lifeA - ttl) <= 60, { expiration: chanA.expiration, secondsFromRequest: lifeA });

  const syncA = await waitForHit('A sync', A, 'sync', 60_000);
  check('A: sync callback received', !!syncA);
  check('A: sync carries the token sent', syncA?.headers['x-goog-channel-token'] === token);
  check('A: sync carries the returned resourceId', syncA?.headers['x-goog-resource-id'] === chanA.resourceId);
  check('A: sync is a POST with no body', syncA?.method === 'POST' && syncA?.bodyBytes === 0);

  // A change on the watched calendar produces a correlated `exists` callback.
  const settleMs = Number(process.env.SETTLE_MS ?? 0);
  out('settle before the first change (ms)', settleMs);
  await sleep(settleMs);
  const start = new Date(Date.now() + 86_400_000);
  const ev = await call('create_event', {
    calendarId,
    summary: 'proof-429 event',
    startTime: start.toISOString(),
    endTime: new Date(start.getTime() + 1_800_000).toISOString(),
  });
  if (!ev.ok) throw new Error('create_event failed');
  const eventId = ev.data.id;
  const ex1 = await waitForHit('A exists (after create_event)', A, 'exists', 90_000);
  check('A: exists callback after create_event', !!ex1);
  check('A: exists carries the token sent', ex1?.headers['x-goog-channel-token'] === token);
  check('A: exists carries the returned resourceId', ex1?.headers['x-goog-resource-id'] === chanA.resourceId);

  const gapMs = Number(process.env.GAP_MS ?? 3000);
  out('gap between a callback and the next change (ms)', gapMs);
  await sleep(gapMs);
  await call('update_event', { calendarId, eventId, summary: 'proof-429 event (changed once)' }, { quiet: true });
  out('change', 'update_event #1 (channel A live)');
  const ex2 = await waitForHit('A exists (after update_event #1)', A, 'exists', 90_000);
  check('A: exists callback after update_event #1', !!ex2);

  // Probe: what Google does when a live channel ID is sent again.
  const dup = await call('watch_events', { calendarId, channelId: A, address, token, ttl });
  out('probe: repeated channelId on a live channel', dup.ok ? 'accepted' : 'refused');

  // Channel B: event-type filter, no token, no ttl. Also the positive control for A's stop.
  const sentB = Date.now();
  const wb = await call('watch_events', { calendarId, channelId: B, address, eventTypes: ['default', 'focusTime'] });
  if (!wb.ok) throw new Error('watch_events (B) failed');
  chanB = wb.data;
  check('B: returned id is the channelId sent', chanB.id === B);
  check('B: no token in the response', chanB.token === undefined);
  check('B: resourceUri carries the eventTypes filter', /eventTypes=default/.test(chanB.resourceUri ?? '') && /eventTypes=focusTime/.test(chanB.resourceUri ?? ''), chanB.resourceUri);
  const lifeB = Math.round((Number(chanB.expiration) - sentB) / 1000);
  check('B: default lifetime is 604800s (within 60s)', Math.abs(lifeB - 604_800) <= 60, { expiration: chanB.expiration, secondsFromRequest: lifeB });
  const syncB = await waitForHit('B sync', B, 'sync', 60_000);
  check('B: sync callback received', !!syncB);
  check('B: token header absent when no token was sent', syncB && syncB.headers['x-goog-channel-token'] === undefined);

  // Stop A with the returned id and resourceId.
  await sleep(Math.max(5000, gapMs)); // let any in-flight A delivery land before the stop
  const sa = await call('stop_channel', { channelId: chanA.id, resourceId: chanA.resourceId });
  check('stop_channel (A) succeeded and confirms both IDs', sa.ok && sa.data.channelId === chanA.id && sa.data.resourceId === chanA.resourceId);
  stoppedA = sa.ok;
  const stopAAt = new Date().toISOString();
  await sleep(3000);

  // Same calendar changes again: B (still open) must hear it; A (stopped) must not.
  await call('update_event', { calendarId, eventId, summary: 'proof-429 event (changed twice)' }, { quiet: true });
  out('change', 'update_event #2 (channel A stopped, channel B live)');
  const exB = await waitForHit('B exists (after update_event #2)', B, 'exists', 90_000);
  check('B: exists callback after update_event #2 (the change did notify)', !!exB);
  await sleep(45_000);
  const lateA = hitsSince(A, stopAAt);
  out('callbacks for A since its stop', { since: stopAAt, count: lateA.length, hits: lateA.map(view) });
  check('A: no callback after stop_channel, 45s past the control delivery', lateA.length === 0);

  // Stop B, change again, and confirm silence on both.
  const sb = await call('stop_channel', { channelId: chanB.id, resourceId: chanB.resourceId });
  check('stop_channel (B) succeeded and confirms both IDs', sb.ok && sb.data.channelId === chanB.id && sb.data.resourceId === chanB.resourceId);
  stoppedB = sb.ok;
  const stopBAt = new Date().toISOString();
  await sleep(3000);
  const del = await call('delete_event', { calendarId, eventId }, { quiet: true });
  out('change', `delete_event (both channels stopped): ${del.ok ? 'deleted' : del.text}`);
  await sleep(60_000);
  const late = [...hitsSince(A, stopAAt), ...hitsSince(B, stopBAt)];
  out('callbacks for A or B since their stops', { count: late.length, hits: late.map(view) });
  check('no callback on either stopped channel 60s after a further change', late.length === 0);

  // Probe: stopping an already stopped channel.
  const again = await call('stop_channel', { channelId: chanA.id, resourceId: chanA.resourceId });
  out('probe: second stop_channel on a stopped channel', again.ok ? 'accepted' : 'refused');
} catch (error) {
  out('ABORTED', String(error?.message ?? error));
  failures.push('aborted');
} finally {
  // Leave nothing behind, whatever happened above.
  if (chanA && !stoppedA) out('cleanup stop A', (await call('stop_channel', { channelId: chanA.id, resourceId: chanA.resourceId })).ok);
  if (chanB && !stoppedB) out('cleanup stop B', (await call('stop_channel', { channelId: chanB.id, resourceId: chanB.resourceId })).ok);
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
