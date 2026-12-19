// Live pairwise pass for watch_changes, watch_file, and stop_channel over the built stdio Drive server.
// Everything it touches it creates: one disposable text file in the test account's My Drive and the
// notification channels it opens. It stops every channel (on failure too), permanently deletes the
// file, and reads it back as not found.
//
// usage: node live.mjs <repo-root> <public-https-address> <receiver-hits.jsonl>
// env:   GOOGLE_MCP_ACCOUNT (the test account label)
//        HEAR_MS (optional; how long to wait for a notification after a change; default 120000)
//        ATTEMPTS (optional; changes to make before concluding a channel is not delivering; default 3)
//        SILENCE_MS (optional; how long a stopped channel must stay silent past the control; default 45000)
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [root, address, hitsFile] = process.argv.slice(2);
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);

const HEAR_MS = Number(process.env.HEAR_MS ?? 120_000);
const ATTEMPTS = Number(process.env.ATTEMPTS ?? 3);
const SILENCE_MS = Number(process.env.SILENCE_MS ?? 45_000);
const run = randomBytes(4).toString('hex');
const token = `proof421-${randomBytes(12).toString('hex')}`; // correlation token; never printed

// Redaction: the correlation token, email addresses, the Cloud project number, and the account's
// My Drive root folder ID (a file's parentId).
const redact = (v) =>
  JSON.parse(
    JSON.stringify(v, (k, val) => (k === 'parentId' && typeof val === 'string' ? '[parent folder id redacted]' : val))
      .replaceAll(token, '[correlation token redacted]')
      .replace(/for project '?\d+'?/g, "for project '[project number redacted]'")
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g, '[email redacted]'),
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
  args: [`${root}/dist/drive/index.js`],
  env: { ...process.env },
});
const client = new Client({ name: 'proof-421-live', version: '0' });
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
  changed: h.headers['x-goog-changed'],
  resourceUri: h.headers['x-goog-resource-uri'],
  messageNumber: h.headers['x-goog-message-number'],
  channelExpiration: h.headers['x-goog-channel-expiration'],
  userAgent: h.headers['user-agent'],
});
const of = (channelId) => hits().filter((h) => h.headers['x-goog-channel-id'] === channelId);
const since = (channelId, iso) => of(channelId).filter((h) => h.at > iso && h.headers['x-goog-resource-state'] !== 'sync');
const waitForSync = async (label, channelId, timeoutMs = 60_000) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const hit = of(channelId).find((h) => h.headers['x-goog-resource-state'] === 'sync');
    if (hit) {
      out(`callback ${label} sync`, { waitedMs: Date.now() - started, ...view(hit) });
      return hit;
    }
    await sleep(500);
  }
  out(`callback ${label} sync`, { waitedMs: timeoutMs, received: false });
  return undefined;
};
// Wait until a channel has had no new request for quietMs (in-flight deliveries have landed).
const settle = async (channelId, quietMs = 15_000, maxMs = 90_000) => {
  const started = Date.now();
  while (Date.now() - started < maxMs) {
    const all = of(channelId);
    const last = all.length ? Date.parse(all[all.length - 1].at) : 0;
    if (Date.now() - last >= quietMs) return;
    await sleep(1000);
  }
};

// The channels this pass opened; every one is stopped in `finally` if it was not stopped before.
const opened = [];
const open = async (label, tool, args) => {
  const sentAt = Date.now();
  const r = await call(tool, args);
  if (!r.ok) return { label, ok: false, text: r.text };
  const ch = { label, ok: true, tool, sentAt, sent: args, ...r.data, stopped: false };
  opened.push(ch);
  return ch;
};
const stop = async (ch) => {
  const r = await call('stop_channel', { channelId: ch.id, resourceId: ch.resourceId });
  check(
    `stop_channel (${ch.label}) succeeded and confirms both IDs`,
    r.ok && r.data.channelId === ch.id && r.data.resourceId === ch.resourceId && Object.keys(r.data).length === 2,
  );
  if (r.ok) {
    ch.stopped = true;
    ch.stoppedAt = new Date().toISOString();
  }
  return r;
};
const life = (ch) => Math.round((Number(ch.expiration) - ch.sentAt) / 1000);

let fileId;
let changeNo = 0;
// One disposable change to the file: alternately new content and a new description.
const change = async () => {
  changeNo += 1;
  const at = new Date().toISOString();
  const r =
    changeNo % 2 === 1
      ? await call('upload_file_revision', { fileId, contentMimeType: 'text/plain', textContent: `proof-421 ${run} content ${changeNo}\n` }, { quiet: true })
      : await call('update_file', { fileId, description: `proof-421 ${run} description ${changeNo}` }, { quiet: true });
  out('change', { n: changeNo, kind: changeNo % 2 === 1 ? 'upload_file_revision (content)' : 'update_file (description)', ok: r.ok, error: r.ok ? undefined : r.text });
  return at;
};
// Change the file until every listed channel has delivered a notification made after the round began.
// One missed notification does not fail the round; a channel that never delivers does.
const changeUntilHeard = async (round, channels) => {
  const roundStart = new Date().toISOString();
  const heard = new Map();
  for (let attempt = 1; attempt <= ATTEMPTS && heard.size < channels.length; attempt++) {
    const changedAt = await change();
    const started = Date.now();
    while (Date.now() - started < HEAR_MS && heard.size < channels.length) {
      for (const ch of channels) {
        if (heard.has(ch.id)) continue;
        const hit = since(ch.id, roundStart)[0];
        if (hit) {
          heard.set(ch.id, hit);
          out(`callback ${ch.label} (${round})`, { attempt, msAfterThisChange: Date.parse(hit.at) - Date.parse(changedAt), ...view(hit) });
        }
      }
      await sleep(500);
    }
    for (const ch of channels) if (!heard.has(ch.id)) out(`no callback ${ch.label} (${round})`, { attempt, waitedMs: HEAR_MS });
  }
  for (const ch of channels) {
    const hit = heard.get(ch.id);
    check(`${ch.label}: notification after a change (${round})`, !!hit);
    if (hit) {
      check(`${ch.label}: that notification is a POST with no body (${round})`, hit.method === 'POST' && hit.bodyBytes === 0);
      check(`${ch.label}: it carries the returned resourceId (${round})`, hit.headers['x-goog-resource-id'] === ch.resourceId);
      check(
        `${ch.label}: its token header ${ch.sent.token ? 'matches the token sent' : 'is absent (none sent)'} (${round})`,
        ch.sent.token ? hit.headers['x-goog-channel-token'] === token : hit.headers['x-goog-channel-token'] === undefined,
      );
    }
  }
  return heard;
};
const silent = (label, channels) => {
  const late = channels.flatMap((ch) => since(ch.id, ch.stoppedAt).concat(of(ch.id).filter((h) => h.at > ch.stoppedAt && h.headers['x-goog-resource-state'] === 'sync')));
  out(`callbacks since stop: ${label}`, { channels: channels.map((c) => ({ label: c.label, stoppedAt: c.stoppedAt })), count: late.length, hits: late.map(view) });
  check(`no callback on stopped channel(s) ${channels.map((c) => c.label).join(', ')}: ${label}`, late.length === 0);
};

const C = randomUUID(); // changes feed; token; requested expiration
const F = randomUUID(); // one file; token; default expiration
const K = randomUUID(); // changes feed; no token; feed filters; default expiration; the control for C
const G = randomUUID(); // the same file as F; no token; requested expiration; the control for F
let chC;
let chF;
let chK;
let chG;

try {
  // The served definitions: annotations, source metadata, and the advertised input shape.
  const listed = (await client.listTools()).tools;
  for (const name of ['watch_changes', 'watch_file', 'stop_channel']) {
    const t = listed.find((x) => x.name === name);
    out(`tools/list ${name}`, {
      annotations: t?.annotations,
      _meta: t?._meta,
      required: t?.inputSchema?.required,
      properties: Object.keys(t?.inputSchema?.properties ?? {}),
      additionalProperties: t?.inputSchema?.additionalProperties,
      addressSchema: t?.inputSchema?.properties?.address && { ...t.inputSchema.properties.address, description: undefined },
      outputProperties: Object.keys(t?.outputSchema?.properties ?? {}),
      outputRequired: t?.outputSchema?.required,
    });
  }
  out('tools/list count', listed.length);

  // Antecedent: a disposable text file, so no existing file is watched or changed.
  const made = await call('create_file', {
    title: `proof-421 watch channels ${run}.txt`,
    contentMimeType: 'text/plain',
    textContent: `proof-421 ${run} content 0\n`,
    disableConversionToGoogleType: true,
  });
  if (!made.ok) throw new Error('create_file failed');
  fileId = made.data.id;

  // The caller-held checkpoint the feed watch starts from.
  const start = await call('get_start_page_token', {});
  if (!start.ok || !start.data.startPageToken) throw new Error('get_start_page_token failed');
  const pageToken = start.data.startPageToken;

  // Channel C: the changes feed, with a token and an expiration two hours ahead (a string of digits).
  const wantC = Date.now() + 2 * 3600_000;
  chC = await open('C changes', 'watch_changes', { pageToken, channelId: C, address, token, expiration: String(wantC) });
  if (!chC.ok) throw new Error('watch_changes (C) failed');
  check('C: returned id is the channelId sent', chC.id === C);
  check('C: resourceId returned, non-empty', typeof chC.resourceId === 'string' && chC.resourceId.length > 0);
  check('C: resourceUri names the changes feed', /\/drive\/v3\/changes/.test(chC.resourceUri ?? ''), chC.resourceUri);
  check('C: token echoed in the response', chC.token === token);
  check('C: returned expiration is the one requested, two hours ahead (within 60s)', Math.abs(Number(chC.expiration) - wantC) <= 60_000, {
    requested: String(wantC),
    returned: chC.expiration,
    secondsFromRequest: life(chC),
  });

  // Channel F: one file, with a token and no expiration.
  chF = await open('F file', 'watch_file', { fileId, channelId: F, address, token });
  if (!chF.ok) throw new Error('watch_file (F) failed');
  check('F: returned id is the channelId sent', chF.id === F);
  check('F: resourceId returned, non-empty', typeof chF.resourceId === 'string' && chF.resourceId.length > 0);
  check('F: resourceUri names the watched file', (chF.resourceUri ?? '').includes(`/files/${fileId}`), chF.resourceUri);
  check('F: token echoed in the response', chF.token === token);
  check('F: default lifetime is 3600s (within 60s)', Math.abs(life(chF) - 3600) <= 60, { expiration: chF.expiration, secondsFromRequest: life(chF) });
  check('F and C are different resources', chF.resourceId !== chC.resourceId);

  // Channel K: the changes feed again, no token, both feed filters set, no expiration. The control.
  chK = await open('K changes control', 'watch_changes', { pageToken, channelId: K, address, includeRemoved: false, restrictToMyDrive: true });
  if (!chK.ok) throw new Error('watch_changes (K) failed');
  check('K: returned id is the channelId sent', chK.id === K);
  check('K: no token in the response', chK.token === undefined);
  check('K: default lifetime is 3600s (within 60s)', Math.abs(life(chK) - 3600) <= 60, { expiration: chK.expiration, secondsFromRequest: life(chK) });
  out('K: resourceUri (shows which filters Google recorded)', chK.resourceUri);

  // Channel G: the same file as F, no token, an expiration thirty minutes ahead. The control for F.
  const wantG = Date.now() + 1800_000;
  chG = await open('G file control', 'watch_file', { fileId, channelId: G, address, expiration: String(wantG) });
  if (!chG.ok) throw new Error('watch_file (G) failed');
  check('G: returned id is the channelId sent', chG.id === G);
  check('G: no token in the response', chG.token === undefined);
  check('G: returned expiration is the one requested, thirty minutes ahead (within 60s)', Math.abs(Number(chG.expiration) - wantG) <= 60_000, {
    requested: String(wantG),
    returned: chG.expiration,
    secondsFromRequest: life(chG),
  });

  for (const ch of [chC, chF, chK, chG]) {
    const s = await waitForSync(ch.label, ch.id);
    check(`${ch.label}: sync callback received`, !!s);
    check(`${ch.label}: sync is a POST with no body`, s?.method === 'POST' && s?.bodyBytes === 0);
    check(`${ch.label}: sync carries the returned resourceId`, s?.headers['x-goog-resource-id'] === ch.resourceId);
    check(
      `${ch.label}: sync token header ${ch.sent.token ? 'matches the token sent' : 'is absent (none sent)'}`,
      !!s && (ch.sent.token ? s.headers['x-goog-channel-token'] === token : s.headers['x-goog-channel-token'] === undefined),
    );
  }

  // Round 1: all four channels are open; a change to the file must reach each of them.
  const r1 = await changeUntilHeard('round 1, all open', [chF, chG, chC, chK]);
  out('resource states seen', { file: r1.get(F)?.headers['x-goog-resource-state'], changes: r1.get(C)?.headers['x-goog-resource-state'] });

  // What a notification is for: the caller reads the feed from the checkpoint it holds.
  const feed = await call('list_changes', { pageToken }, { quiet: true });
  const own = feed.ok ? feed.data.changes.filter((c) => c.fileId === fileId) : [];
  out('list_changes from the saved checkpoint', {
    pageToken,
    ownEntries: own.map((c) => ({ fileId: c.fileId, removed: c.removed, changeType: c.changeType, time: c.time, title: c.file?.title })),
    otherEntriesNotShown: feed.ok ? feed.data.changes.length - own.length : undefined,
    newStartPageToken: feed.data?.newStartPageToken,
    error: feed.ok ? undefined : feed.text,
  });
  check('list_changes from the checkpoint the watch was opened with reports the changed file', own.length >= 1);

  // Probes: what Google does with inputs the stub tests cannot settle. Recorded, not asserted.
  const dup = await open('probe duplicate id', 'watch_changes', { pageToken, channelId: C, address });
  out('probe: repeated channelId on a live channel', dup.ok ? 'accepted' : 'refused');
  const farFile = Date.now() + 7 * 86_400_000;
  const pf = await open('probe file +7d', 'watch_file', { fileId, channelId: randomUUID(), address, expiration: String(farFile) });
  out('probe: watch_file with expiration 7 days ahead (documented maximum: 1 day)', pf.ok ? { requested: String(farFile), returned: pf.expiration, secondsFromRequest: life(pf) } : 'refused');
  const farFeed = Date.now() + 30 * 86_400_000;
  const pc = await open('probe changes +30d', 'watch_changes', { pageToken, channelId: randomUUID(), address, expiration: String(farFeed) });
  out('probe: watch_changes with expiration 30 days ahead (documented maximum: 1 week)', pc.ok ? { requested: String(farFeed), returned: pc.expiration, secondsFromRequest: life(pc) } : 'refused');
  const past = await open('probe past expiration', 'watch_file', { fileId, channelId: randomUUID(), address, expiration: String(Date.now() - 60_000) });
  out('probe: watch_file with an expiration in the past', past.ok ? { returned: past.expiration, secondsFromRequest: life(past) } : 'refused');
  const nofile = await open('probe unknown file', 'watch_file', { fileId: 'proof421NoSuchFile', channelId: randomUUID(), address });
  out('probe: watch_file on an unknown fileId', nofile.ok ? 'accepted' : 'refused');
  const badTok = await open('probe bad page token', 'watch_changes', { pageToken: 'not-a-page-token', channelId: randomUUID(), address });
  out('probe: watch_changes with an invalid pageToken', badTok.ok ? 'accepted' : 'refused');
  const noDrive = await open('probe unknown drive', 'watch_changes', { pageToken, driveId: '0AProof421NoSuchDrive', channelId: randomUUID(), address });
  out('probe: watch_changes with an unknown driveId', noDrive.ok ? 'accepted' : 'refused');
  for (const p of [dup, pf, pc, past, nofile, badTok, noDrive]) if (p.ok) await stop(p);

  // Stop F with the returned id and resourceId. G (still open on the same file) is the control
  // for F's silence; C must keep hearing the feed.
  await settle(F);
  await stop(chF);
  await sleep(3000);
  await changeUntilHeard('round 2, F stopped', [chG, chC]);
  await sleep(SILENCE_MS);
  silent(`${SILENCE_MS / 1000}s past the control deliveries on G and C`, [chF]);

  // Stop C. K (still open, same feed) is the control for C's silence.
  await settle(C);
  await stop(chC);
  await sleep(3000);
  await changeUntilHeard('round 3, F and C stopped', [chG, chK]);
  await sleep(SILENCE_MS);
  silent(`${SILENCE_MS / 1000}s past the control deliveries on G and K`, [chF, chC]);

  // Stop K and G, change again, and confirm silence on all four.
  await settle(K);
  await stop(chK);
  await settle(G);
  await stop(chG);
  await sleep(3000);
  await change();
  await sleep(SILENCE_MS + 30_000);
  silent(`${(SILENCE_MS + 30_000) / 1000}s after a further change, every channel stopped`, [chF, chC, chK, chG]);

  // Probe: stopping an already stopped channel.
  const again = await call('stop_channel', { channelId: chF.id, resourceId: chF.resourceId });
  out('probe: second stop_channel on a stopped channel', again.ok ? 'accepted' : 'refused');
} catch (error) {
  out('ABORTED', String(error?.message ?? error));
  failures.push('aborted');
} finally {
  // Leave nothing behind, whatever happened above.
  for (const ch of opened) {
    if (ch.stopped) continue;
    const r = await call('stop_channel', { channelId: ch.id, resourceId: ch.resourceId });
    ch.stopped = r.ok;
    out(`cleanup stop ${ch.label}`, r.ok);
  }
  if (fileId) {
    const d = await call('delete_file', { fileId });
    check('delete_file removed the disposable file', d.ok);
    const g = await call('get_file_metadata', { fileId });
    check('the disposable file reads as not found', !g.ok && /not found/i.test(g.text ?? ''));
  }
  const total = hits();
  const tally = (id) => total.filter((h) => h.headers['x-goog-channel-id'] === id).map((h) => `${h.headers['x-goog-message-number']}:${h.headers['x-goog-resource-state']}${h.headers['x-goog-changed'] ? `(${h.headers['x-goog-changed']})` : ''}`);
  out('receiver totals', Object.fromEntries(opened.map((ch) => [ch.label, tally(ch.id)])));
  out('channels opened and stopped', opened.map((ch) => ({ label: ch.label, id: ch.id, resourceId: ch.resourceId, stopped: ch.stopped })));
  check('every channel this pass opened was stopped', opened.every((ch) => ch.stopped));
  out('verdict', failures.length === 0 ? 'PASS' : { FAIL: failures });
  await client.close();
}
process.exit(failures.length === 0 ? 0 : 1);
