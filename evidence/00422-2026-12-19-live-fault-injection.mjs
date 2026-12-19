// Fault injection against real Drive for create_file_from_path.
// The built handler (dist) runs unchanged against a real upload session. A wrapper around the
// account's request transport decides which of Drive's answers reach the handler, so the
// interruption is injected while every byte count and status below is Drive's own.
// Usage: node live-faults.mjs <worktree> <workdir>
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const [worktree, workdir] = process.argv.slice(2);
const dist = (p) => path.join(worktree, 'dist', p);
const { drive: makeDrive } = await import(path.join(worktree, 'node_modules/@googleapis/drive/build/index.js'));
const { authorizedClient } = await import(dist('auth/oauth.js'));
const { handler } = await import(dist('drive/methods/create_file_from_path/handler.js'));
const { schema } = await import(dist('drive/methods/create_file_from_path/schema.js'));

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
const auth = await authorizedClient('agents');
const drive = makeDrive({ version: 'v3', auth });
const real = auth.request.bind(auth);

/** The plan for one scenario: called for each session PUT, returns what to do with it. */
let plan = () => 'pass';
let puts = 0;
let sessionUri;
const interruption = (why) => new Error(`injected interruption: ${why}`);

auth.request = async (options) => {
  const isUpload = typeof options.url === 'string' && options.url.includes('/upload/drive/v3/files');
  if (!isUpload) return real(options);
  if (options.method !== 'PUT') {
    // Read what the handler sent before the transport takes the options over.
    const sent = `${options.method} ${options.url}?${new URLSearchParams(options.params)}  headers: ${JSON.stringify(options.headers)}  body: ${options.data}`;
    const answer = await real(options);
    sessionUri = answer.headers.get('location') ?? undefined;
    say(`  -> ${sent}`);
    say(`  <- ${answer.status}  Location: ${sessionUri}`);
    return answer;
  }
  puts += 1;
  const range = options.headers['Content-Range'];
  const bytes = options.data === undefined ? 0 : options.data.byteLength;
  const action = plan({ n: puts, range, bytes, asking: options.data === undefined });
  say(`  -> PUT #${puts}  Content-Range: ${range}  body: ${bytes} bytes`);
  if (action === 'pass') {
    const answer = await real(options);
    say(`  <- ${answer.status}  Range: ${answer.headers.get('range')}${answer.status < 300 ? `  body: ${JSON.stringify(answer.data)}` : ''}`);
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
say(`# create_file_from_path fault injection against real Drive, ${stamp}`);
say(`code under test: ${execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every fixture below is made and removed by this pass');
say('method: the built handler runs unchanged; lines marked [injected] are the only interference, at the request transport');

const blob = path.join(workdir, 'issue-422-faults.bin');
execFileSync('sh', ['-c', `head -c 27000000 /dev/urandom > '${blob}'`]);
const bytes = await readFile(blob);
const md5 = createHash('md5').update(bytes).digest('hex');
const sha256 = createHash('sha256').update(bytes).digest('hex');
say('', `fixture: ${blob}, ${bytes.byteLength} bytes, md5 ${md5}, sha256 ${sha256}`);

const folder = (await drive.files.create({ requestBody: { name: `issue-422-faults-${stamp}`, mimeType: 'application/vnd.google-apps.folder' }, fields: 'id' })).data.id;
say(`antecedent folder: ${folder}`);
const childrenOf = async () => (await drive.files.list({ q: `'${folder}' in parents`, fields: 'files(id,name,size)' })).data.files ?? [];
const made = [];

async function scenario(title, name, thePlan) {
  say('', `## ${title}`);
  plan = thePlan;
  puts = 0;
  sessionUri = undefined;
  const started = Date.now();
  try {
    const result = schema.output.parse(await handler(drive, schema.input.parse({ path: blob, name, parents: [folder] })));
    say(`  handler returned in ${Date.now() - started} ms: ${JSON.stringify(result)}`);
    made.push(result.id);
    return { result };
  } catch (error) {
    say(`  handler threw in ${Date.now() - started} ms: ${error.message}`);
    return { error };
  } finally {
    plan = () => 'pass';
  }
}

// ---- 1. Interruptions with partial acknowledgement, a lost answer, and a lost final answer
let chunkPuts = 0;
const one = await scenario(
  '1. A chunk cut mid-body, a lost answer, and a lost final answer; the upload must still complete byte-exact',
  'issue-422-interrupted.bin',
  ({ asking, range }) => {
    if (asking) return 'pass';
    chunkPuts += 1;
    if (chunkPuts === 2) return { truncateTo: 4 * MiB };
    if (chunkPuts === 3) return 'lose-answer';
    if (range.endsWith(`-${bytes.byteLength - 1}/${bytes.byteLength}`)) return 'lose-answer';
    return 'pass';
  },
);
check('the handler returned a file', one.result !== undefined, one.error?.message ?? '');
if (one.result) {
  check('fileSize equals the local size', one.result.fileSize === String(bytes.byteLength), one.result.fileSize);
  check('the projected fields are present after recovery (parentId, title)', one.result.parentId === folder && one.result.title === 'issue-422-interrupted.bin');
  const stored = (await drive.files.get({ fileId: one.result.id, fields: 'id,size,md5Checksum,sha256Checksum' })).data;
  say(`  files.get: ${JSON.stringify(stored)}`);
  check('Drive md5Checksum equals the local md5', stored.md5Checksum === md5);
  check('Drive sha256Checksum equals the local sha256', stored.sha256Checksum === sha256);
}
check('exactly one file exists for this upload (no duplicate from the resent bytes)', (await childrenOf()).length === made.length, `${(await childrenOf()).length} in folder`);

// ---- 2. The session ends mid-upload
const before2 = (await childrenOf()).length;
const two = await scenario(
  '2. The session is ended after the first chunk; the call must fail at once and report no file',
  'issue-422-session-ended.bin',
  ({ n }) => (n === 2 ? 'cancel-first' : 'pass'),
);
check('the handler threw', two.error !== undefined);
check('the error names the ended session', /Drive ended the session \(HTTP 4\d\d/.test(two.error?.message ?? ''), two.error?.message ?? '');
check('it failed at once: two PUTs, no retry', puts === 2, `${puts} PUTs`);
check('no file was created', (await childrenOf()).length === before2);

// ---- 3. The connection stays down
const before3 = (await childrenOf()).length;
const three = await scenario(
  '3. Every request after the first chunk is interrupted; the call must give up and report no file',
  'issue-422-stalled.bin',
  ({ n }) => (n === 1 ? 'pass' : 'drop'),
);
check('the handler threw', three.error !== undefined);
check('the error reports the stall and the acknowledged byte', /6 consecutive attempts got no new bytes acknowledged past byte 8388608 of 27000000\. Call again to start a new upload\./.test(three.error?.message ?? ''), three.error?.message ?? '');
check('no file was created', (await childrenOf()).length === before3);
if (sessionUri) {
  const cancelled = await real({ method: 'DELETE', url: sessionUri, headers: { 'Content-Length': '0' }, validateStatus: () => true });
  say(`  cleanup: the abandoned session is ended; DELETE answered ${cancelled.status}`);
}

// ---- Cleanup
say('', '## Cleanup');
const remaining = await childrenOf();
check('the folder holds only files this pass reported', remaining.every((f) => made.includes(f.id)) && remaining.length === made.length, JSON.stringify(remaining));
for (const id of [...remaining.map((f) => f.id), folder]) {
  const deleted = await drive.files.delete({ fileId: id });
  say(`  files.delete ${id}: ${deleted.status}`);
}
for (const id of [...remaining.map((f) => f.id), folder]) {
  const status = await drive.files.get({ fileId: id, fields: 'id' }).then((r) => r.status, (e) => e.response?.status ?? e.message);
  check(`${id} is gone`, status === 404, `GET answered ${status}`);
}
await rm(workdir, { recursive: true, force: true });
say('', `## Result: ${failures.length === 0 ? 'every check passed' : `${failures.length} FAILED: ${failures.join('; ')}`}`);
process.exit(failures.length === 0 ? 0 : 1);
