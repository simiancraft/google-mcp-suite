// The wire requests of update_file_from_path, and fault injection, against real Drive.
// The built handler (dist) runs unchanged against a real upload session. A wrapper around the
// account's request transport prints every upload request and Drive's answer, and in the fault
// scenarios decides which of Drive's answers reach the handler, so each interruption is injected
// while every byte count and status below is Drive's own.
// Usage: node live-wire-and-faults.mjs <checkout with dist built from the head> <workdir>
// Every Drive fixture is made by this pass and permanently deleted by it.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

const [worktree, workdir] = process.argv.slice(2);
const dist = (p) => path.join(worktree, 'dist', p);
const { drive: makeDrive } = await import(path.join(worktree, 'node_modules/@googleapis/drive/build/index.js'));
const { authorizedClient } = await import(dist('auth/oauth.js'));
const { handler } = await import(dist('drive/methods/update_file_from_path/handler.js'));
const { schema } = await import(dist('drive/methods/update_file_from_path/schema.js'));

const redact = (text) =>
  String(text)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/(upload_id|session_crd)=[^&\s"']+/g, '$1=<redacted>')
    .replaceAll(os.homedir(), '~');
const say = (...lines) => console.log(redact(lines.join('\n')));
const failures = [];
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};

const MiB = 1024 * 1024;
const SIZE = 25 * MiB + 1;
const auth = await authorizedClient('agents');
const drive = makeDrive({ version: 'v3', auth });
const real = auth.request.bind(auth);

/** The plan for one scenario: called for each session PUT, returns what to do with it. */
let plan = () => 'pass';
let puts = 0;
let ranges = [];
let sessionUri;
let sessionRequest;
const interruption = (why) => new Error(`injected interruption: ${why}`);

auth.request = async (options) => {
  const isUpload = typeof options.url === 'string' && options.url.includes('/upload/drive/v3/files');
  if (!isUpload) return real(options);
  if (options.method !== 'PUT') {
    // Read what the handler sent before the transport takes the options over.
    sessionRequest = { method: options.method, url: options.url, params: { ...options.params }, headers: { ...options.headers }, data: options.data };
    const sent = `${options.method} ${options.url}?${new URLSearchParams(options.params)}\n     headers: ${JSON.stringify(options.headers)}\n     body: ${options.data}`;
    const answer = await real(options);
    sessionUri = answer.headers.get('location') ?? undefined;
    say(`  -> ${sent}`);
    say(`  <- ${answer.status}  Location: ${sessionUri}  body: ${JSON.stringify(answer.data)}`);
    return answer;
  }
  puts += 1;
  const range = options.headers['Content-Range'];
  ranges.push(range);
  const bytes = options.data === undefined ? 0 : options.data.byteLength;
  const action = await plan({ n: puts, range, bytes, asking: options.data === undefined });
  say(`  -> PUT #${puts}  Content-Range: ${range}  body: ${bytes} bytes`);
  if (action === 'pass') {
    const answer = await real(options);
    say(`  <- ${answer.status}  Range: ${answer.headers.get('range')}${answer.status < 300 ? `  body: ${JSON.stringify(answer.data)}` : answer.status >= 400 ? `  body: ${JSON.stringify(answer.data)}` : ''}`);
    return answer;
  }
  if (action === 'drop') {
    say('     [injected] the request never leaves; the handler sees an interruption');
    throw interruption('request not sent');
  }
  if (action === 'lose-answer') {
    const answer = await real(options);
    say(`     [injected] Drive answered ${answer.status} (Range: ${answer.headers.get('range')}); the answer is withheld and the handler sees an interruption`);
    throw interruption('answer lost');
  }
  if (typeof action === 'object' && action.truncateTo !== undefined) {
    // Deliver only a prefix of the chunk, as a connection cut mid-body would, then lose the answer.
    const [, first, , total] = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
    const cut = `bytes ${first}-${Number(first) + action.truncateTo - 1}/${total}`;
    const answer = await real({ ...options, headers: { ...options.headers, 'Content-Range': cut }, data: options.data.subarray(0, action.truncateTo) });
    say(`     [injected] only ${action.truncateTo} bytes of the chunk reach Drive (${cut}); Drive answered ${answer.status} (Range: ${answer.headers.get('range')}); the answer is withheld and the handler sees an interruption`);
    throw interruption('connection cut mid-chunk');
  }
  if (action === 'cancel-first') {
    const cancelled = await real({ method: 'DELETE', url: options.url, headers: { 'Content-Length': '0' }, validateStatus: () => true });
    say(`     [injected] the session is ended first: DELETE on the session URI answered ${cancelled.status}`);
    const answer = await real(options);
    say(`  <- ${answer.status}  body: ${JSON.stringify(answer.data)}`);
    return answer;
  }
  throw new Error(`unknown action ${action}`);
};

const stamp = new Date().toISOString();
await rm(workdir, { recursive: true, force: true });
await mkdir(workdir, { recursive: true });
say(`# update_file_from_path: wire requests and fault injection against real Drive, ${stamp}`);
say(`code under test: ${execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every Drive fixture below is made and removed by this pass');
say('method: the built handler runs unchanged; lines marked [injected] are the only interference, at the request transport');
say('redacted: email addresses and the upload session identifier');

/** A fresh local file of SIZE random bytes, with its checksums. */
async function fixture(name) {
  const file = path.join(workdir, name);
  execFileSync('sh', ['-c', `head -c ${SIZE} /dev/urandom > '${file}'`]);
  const bytes = await readFile(file);
  return { file, md5: createHash('md5').update(bytes).digest('hex'), sha256: createHash('sha256').update(bytes).digest('hex') };
}

const folder = (await drive.files.create({ requestBody: { name: `issue-425-faults-${stamp}`, mimeType: 'application/vnd.google-apps.folder' }, fields: 'id' })).data.id;
const original = Buffer.from(`issue 425 fault pass, original content, ${stamp}\n`);
const target = (
  await drive.files.create({
    requestBody: { name: 'issue-425-target.bin', parents: [folder], description: 'issue 425 fault pass; disposable' },
    media: { mimeType: 'application/octet-stream', body: Readable.from(original) },
    fields: 'id',
  })
).data.id;
say('', `antecedents: folder ${folder}; blob ${target} (issue-425-target.bin, ${original.byteLength} bytes, md5 ${createHash('md5').update(original).digest('hex')})`);

/** What Drive holds for the target: the file fields a replacement must keep or change, and its revisions. */
async function state() {
  const file = (await drive.files.get({ fileId: target, fields: 'id,name,parents,description,mimeType,size,md5Checksum,sha256Checksum,headRevisionId,modifiedTime' })).data;
  const revisions = ((await drive.revisions.list({ fileId: target, fields: 'revisions(id,size,md5Checksum)' })).data.revisions ?? []).map((r) => `${r.id}:${r.size}:${r.md5Checksum}`);
  return { file, revisions };
}
const brief = (s) => `head ${s.file.headRevisionId}, size ${s.file.size}, md5 ${s.file.md5Checksum}, ${s.revisions.length} revision(s), modifiedTime ${s.file.modifiedTime}`;
const unchanged = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const childrenOf = async () => (await drive.files.list({ q: `'${folder}' in parents`, fields: 'files(id,name,size)' })).data.files ?? [];

async function scenario(title, file, thePlan) {
  say('', `## ${title}`);
  plan = thePlan;
  puts = 0;
  ranges = [];
  sessionUri = undefined;
  sessionRequest = undefined;
  const started = Date.now();
  try {
    const result = schema.output.parse(await handler(drive, schema.input.parse({ fileId: target, path: file })));
    say(`  handler returned in ${Date.now() - started} ms: ${JSON.stringify(result)}`);
    return { result };
  } catch (error) {
    say(`  handler threw in ${Date.now() - started} ms: ${error.message}`);
    return { error };
  } finally {
    plan = () => 'pass';
  }
}

/** After a completed replacement: same file, new bytes, one more revision, everything else kept. */
function checkReplaced(label, before, after, local, result) {
  check(`${label}: the handler returned the file, same ID`, result?.id === target, result?.id ?? '');
  check(`${label}: Drive md5Checksum equals the local md5`, after.file.md5Checksum === local.md5, `${after.file.md5Checksum} vs ${local.md5}`);
  check(`${label}: Drive sha256Checksum equals the local sha256`, after.file.sha256Checksum === local.sha256);
  check(`${label}: size is ${SIZE}`, after.file.size === String(SIZE) && result?.fileSize === String(SIZE), after.file.size);
  check(`${label}: exactly one revision was added, and the earlier ones are intact`, after.revisions.length === before.revisions.length + 1 && unchanged(after.revisions.slice(0, -1), before.revisions), `${before.revisions.length} -> ${after.revisions.length}`);
  check(`${label}: a new head revision`, after.file.headRevisionId !== before.file.headRevisionId && after.revisions.at(-1).startsWith(`${after.file.headRevisionId}:`));
  check(`${label}: name, parent, description, and MIME type are kept`, ['name', 'description', 'mimeType'].every((k) => after.file[k] === before.file[k]) && unchanged(after.file.parents, before.file.parents), `${after.file.name}, ${after.file.mimeType}`);
}

// ---- 1. The clean transfer, with the wire shown, and a read of the file partway
const s0 = await state();
say(`  before: ${brief(s0)}`);
const f1 = await fixture('issue-425-one.bin');
let midway;
const one = await scenario(`1. A clean replacement of ${SIZE} bytes (md5 ${f1.md5}); the file is read after Drive holds 16 MiB of it`, f1.file, async ({ n }) => {
  if (n === 3) {
    midway = await state();
    say(`     [read, not injected] with 16777216 of ${SIZE} bytes acknowledged, Drive reports the file as: ${brief(midway)}`);
  }
  return 'pass';
});
const s1 = await state();
say(`  after: ${brief(s1)}`);
check('the session request is PATCH on the file\'s upload URL', sessionRequest?.method === 'PATCH' && sessionRequest?.url === `https://www.googleapis.com/upload/drive/v3/files/${target}`, `${sessionRequest?.method} ${sessionRequest?.url}`);
check('its parameters are uploadType=resumable, the File fields, and supportsAllDrives=true', sessionRequest?.params.uploadType === 'resumable' && sessionRequest?.params.supportsAllDrives === true && typeof sessionRequest?.params.fields === 'string' && Object.keys(sessionRequest.params).length === 3, Object.keys(sessionRequest?.params ?? {}).join(', '));
check('its body is the empty file resource {}', sessionRequest?.data === '{}', String(sessionRequest?.data));
check('it declares the length and the file\'s current MIME type', sessionRequest?.headers['X-Upload-Content-Length'] === String(SIZE) && sessionRequest?.headers['X-Upload-Content-Type'] === 'application/octet-stream', JSON.stringify(sessionRequest?.headers));
check('four PUTs carry the file in 8 MiB chunks', unchanged(ranges, [`bytes 0-8388607/${SIZE}`, `bytes 8388608-16777215/${SIZE}`, `bytes 16777216-25165823/${SIZE}`, `bytes 25165824-${SIZE - 1}/${SIZE}`]), ranges.join(' | '));
check('partway through, the file still has its original content and revisions', midway !== undefined && unchanged(midway, s0), midway ? brief(midway) : 'not read');
checkReplaced('clean', s0, s1, f1, one.result);

// ---- 2. Interruptions with partial acknowledgement, a lost answer, and a lost final answer
const f2 = await fixture('issue-425-two.bin');
let chunkPuts = 0;
const two = await scenario(
  `2. A chunk cut mid-body, a lost answer, and a lost final answer (md5 ${f2.md5}); the replacement must still complete byte-exact, once`,
  f2.file,
  ({ asking, range }) => {
    if (asking) return 'pass';
    chunkPuts += 1;
    if (chunkPuts === 2) return { truncateTo: 4 * MiB };
    if (chunkPuts === 3) return 'lose-answer';
    if (range.endsWith(`-${SIZE - 1}/${SIZE}`)) return 'lose-answer';
    return 'pass';
  },
);
const s2 = await state();
say(`  after: ${brief(s2)}`);
check('the handler returned a file after the interruptions', two.result !== undefined, two.error?.message ?? '');
check('the chunk after the cut starts at the byte Drive acknowledged, not the byte sent', ranges.includes(`bytes 12582912-20971519/${SIZE}`), ranges.join(' | '));
checkReplaced('interrupted', s1, s2, f2, two.result);

// ---- 3. The session ends mid-upload
const f3 = await fixture('issue-425-three.bin');
const three = await scenario(
  '3. The session is ended after the first chunk; the call must fail at once and leave the file as it was',
  f3.file,
  ({ n }) => (n === 2 ? 'cancel-first' : 'pass'),
);
const s3 = await state();
say(`  after: ${brief(s3)}`);
check('the handler threw', three.error !== undefined);
check('the error names the ended session', /The upload did not complete: Drive ended the session \(HTTP 4\d\d/.test(three.error?.message ?? ''), three.error?.message ?? '');
check('it failed at once: two PUTs, no retry', puts === 2, `${puts} PUTs`);
check('the file is exactly as it was: same head revision, checksum, revisions, and modifiedTime', unchanged(s3, s2));

// ---- 4. The connection stays down
const f4 = await fixture('issue-425-four.bin');
const four = await scenario(
  '4. Every request after the first chunk is interrupted; the call must give up and leave the file as it was',
  f4.file,
  ({ n }) => (n === 1 ? 'pass' : 'drop'),
);
const s4 = await state();
say(`  after: ${brief(s4)}`);
check('the handler threw', four.error !== undefined);
check('the error reports the stall and the acknowledged byte', new RegExp(`6 consecutive attempts got no new bytes acknowledged past byte 8388608 of ${SIZE}\\. Call again to start a new upload\\.`).test(four.error?.message ?? ''), four.error?.message ?? '');
check('the file is exactly as it was', unchanged(s4, s2));
if (sessionUri) {
  const cancelled = await real({ method: 'DELETE', url: sessionUri, headers: { 'Content-Length': '0' }, validateStatus: () => true });
  say(`  cleanup: the abandoned session is ended; DELETE answered ${cancelled.status}`);
}

// ---- 5. The open outcome: the end of the file is sent and no answer ever arrives
const f5 = await fixture('issue-425-five.bin');
const five = await scenario(
  `5. The answer to the last chunk and to every later question is lost (md5 ${f5.md5}); the call must fail and say the outcome is open`,
  f5.file,
  ({ asking, range }) => (asking || range.endsWith(`-${SIZE - 1}/${SIZE}`) ? 'lose-answer' : 'pass'),
);
const s5 = await state();
say(`  after: ${brief(s5)}`);
check('the handler threw', five.error !== undefined);
check('the error says the end of the file was sent and the outcome is open', /The end of the file was sent, so Drive may hold the finished file; look for it before starting a new upload\./.test(five.error?.message ?? ''), five.error?.message ?? '');
say(`  observed: Drive did replace the content: head md5 ${s5.file.md5Checksum} ${s5.file.md5Checksum === f5.md5 ? 'equals' : 'does NOT equal'} the local md5, ${s4.revisions.length} -> ${s5.revisions.length} revisions`);
check('the open outcome is real: Drive holds the new content, in one new revision', s5.file.md5Checksum === f5.md5 && s5.revisions.length === s4.revisions.length + 1);

// ---- 6. A new call after the failures starts over and completes
const f6 = await fixture('issue-425-six.bin');
const six = await scenario(`6. A new call after the failed ones (md5 ${f6.md5}) starts a new upload from the first byte`, f6.file, () => 'pass');
const s6 = await state();
say(`  after: ${brief(s6)}`);
check('it starts at byte 0', ranges[0] === `bytes 0-8388607/${SIZE}`, ranges[0]);
checkReplaced('retry', s5, s6, f6, six.result);

// ---- Cleanup
say('', '## Cleanup');
const remaining = await childrenOf();
check('the folder holds exactly the one target: no scenario made a second file', remaining.length === 1 && remaining[0].id === target, JSON.stringify(remaining));
for (const id of [target, folder]) {
  const deleted = await drive.files.delete({ fileId: id });
  say(`  files.delete ${id}: ${deleted.status}`);
}
for (const id of [target, folder]) {
  const status = await drive.files.get({ fileId: id, fields: 'id' }).then((r) => r.status, (e) => e.response?.status ?? e.message);
  check(`${id} is gone`, status === 404, `GET answered ${status}`);
}
const leftovers = (await drive.files.list({ q: "name contains 'issue-425'", fields: 'files(id,name,trashed)' })).data.files ?? [];
check('no file named issue-425 remains in the account', leftovers.length === 0, JSON.stringify(leftovers));
await rm(workdir, { recursive: true, force: true });
say('', `## ${failures.length === 0 ? 'verdict PASS' : `verdict FAIL: ${failures.length} check(s) failed: ${failures.join('; ')}`}`);
process.exit(failures.length === 0 ? 0 : 1);
