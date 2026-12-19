// Live pass for create_file_from_path over stdio MCP, against the built server.
// Usage: node live-mcp-pass-03.mjs <worktree> <workdir>
// Third version: the registry checks follow main's watch_changes, watch_file, and stop_channel
// (52 tools: 13 tools and 39 methods). Otherwise as the second version: the writerless FIFO
// refusal, the open-descriptor check, and the pairwise uploads and refusals.
// Every fixture is made by this pass and removed by it.
import { createHash } from 'node:crypto';
import { closeSync, constants, createReadStream, openSync } from 'node:fs';
import { mkdir, readdir, readlink, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const [worktree, workdir] = process.argv.slice(2);
const sdk = path.join(worktree, 'node_modules/@modelcontextprotocol/sdk/dist/esm');
const { Client } = await import(path.join(sdk, 'client/index.js'));
const { StdioClientTransport } = await import(path.join(sdk, 'client/stdio.js'));

const redact = (text) =>
  text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/"displayName":"[^"]*"/g, '"displayName":"<redacted>"')
    .replace(/"photoLink":"[^"]*"/g, '"photoLink":"<redacted>"')
    .replace(/0A[\w-]{11}Uk9PVA/g, '<my-drive-root>')
    .replaceAll(os.homedir(), '~');
const say = (...lines) => console.log(redact(lines.join('\n')));
const md5 = (file) =>
  new Promise((resolve, reject) => {
    const hash = createHash('md5');
    createReadStream(file).on('data', (d) => hash.update(d)).on('end', () => resolve(hash.digest('hex'))).on('error', reject);
  });

const failures = [];
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};

async function connect(extraEnv) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_ACCOUNT: 'agents', ...extraEnv };
  const transport = new StdioClientTransport({
    command: 'node',
    args: [path.join(worktree, 'dist/drive/index.js')],
    env,
    stderr: 'inherit',
  });
  const client = new Client({ name: 'issue-422-live-pass', version: '0' });
  await client.connect(transport);
  client.serverPid = transport.pid;
  return client;
}

/** Descriptors the server process holds open on anything under the pass's work directory. */
async function heldOpen(pid) {
  const held = [];
  for (const fd of await readdir(`/proc/${pid}/fd`)) {
    const target = await readlink(`/proc/${pid}/fd/${fd}`).catch(() => '');
    if (target.startsWith(workdir)) held.push(target);
  }
  return held;
}

/** Let a reader stuck opening the FIFO go, if there is one; ENXIO means nobody is waiting. */
function release(fifo) {
  try {
    closeSync(openSync(fifo, constants.O_WRONLY | constants.O_NONBLOCK));
    return 'a reader was still waiting on the FIFO and was released';
  } catch (error) {
    return `no reader was waiting on the FIFO (${error.code})`;
  }
}

/** Call create_file_from_path on a FIFO nobody writes to; the answer must come without a writer. */
async function fifoRefusal(client, fifo, args) {
  const started = Date.now();
  let outcome;
  try {
    const result = await client.callTool({ name: 'create_file_from_path', arguments: { path: fifo, ...args } }, undefined, { timeout: 5_000 });
    const text = (result.content ?? []).map((c) => c.text ?? '').join('\n');
    outcome = { answered: true, isError: result.isError === true, text, id: result.structuredContent?.id };
  } catch (error) {
    outcome = { answered: false, text: String(error.message) };
  }
  const ms = Date.now() - started;
  say(`> create_file_from_path ${JSON.stringify({ path: fifo, ...args })}   (client gives up after 5000 ms; no writer is attached)`, `< ${outcome.answered ? (outcome.isError ? 'isError' : 'ok') : 'NO ANSWER'} in ${ms} ms: ${outcome.text}`);
  say(`  afterwards: ${release(fifo)}`);
  return { ...outcome, ms };
}

/** Call a tool and print the request and the answer; returns { ok, data, text, ms }. */
async function call(client, name, args) {
  const started = Date.now();
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 900_000 });
  const ms = Date.now() - started;
  const text = (result.content ?? []).map((c) => c.text ?? '').join('\n');
  const ok = result.isError !== true;
  say(`> ${name} ${JSON.stringify(args)}`, `< ${ok ? 'ok' : 'isError'} in ${ms} ms: ${ok ? JSON.stringify(result.structuredContent) : text}`);
  return { ok, data: result.structuredContent, text, ms };
}

const files = path.join(workdir, 'files');
await rm(workdir, { recursive: true, force: true });
await mkdir(files, { recursive: true });
const stamp = new Date().toISOString();
say(`# create_file_from_path live pass, ${stamp}`);
say(`code under test: ${execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every fixture below is made and removed by this pass');
say('redacted: email addresses, the account holder display name, the profile photo link, and the My Drive root ID');

// ---- fixtures on disk
const blob = path.join(files, 'issue-422-blob.bin');
execFileSync('sh', ['-c', `head -c 27000000 /dev/urandom > '${blob}'`]);
const blobSize = (await stat(blob)).size;
const blobMd5 = await md5(blob);
const note = path.join(files, 'issue-422-note.txt');
await writeFile(note, 'issue 422 live pass\n');
const noteMd5 = await md5(note);
const empty = path.join(files, 'issue-422-empty.bin');
await writeFile(empty, '');
const outside = path.join(workdir, 'outside.txt');
await writeFile(outside, 'outside the files directory\n');
const tokenPath = path.join(os.homedir(), '.google-mcp/tokens/agents.json');
const alias = path.join(files, 'alias-to-token.json');
await symlink(tokenPath, alias);
const linkOut = path.join(files, 'link-out.txt');
await symlink(outside, linkOut);
const fifo = path.join(files, 'issue-422-pipe');
execFileSync('mkfifo', [fifo]);
say('', '## Local fixtures', `blob ${blob}: ${blobSize} bytes (inline cap is 25 MiB = ${25 * 1024 * 1024}), md5 ${blobMd5}`, `note ${note}: 20 bytes, md5 ${noteMd5}`, `empty ${empty}: 0 bytes`, `pipe ${fifo}: a FIFO with no writer`);

// ================= Server A: no GOOGLE_MCP_FILES_DIR
say('', '## Server A: dist/drive/index.js over stdio, GOOGLE_MCP_FILES_DIR unset');
const a = await connect({});
const listed = await a.listTools();
const tool = listed.tools.find((t) => t.name === 'create_file_from_path');
say(`tools/list: ${listed.tools.length} tools`);
say(`create_file_from_path annotations: ${JSON.stringify(tool?.annotations)}`);
say(`create_file_from_path _meta: ${JSON.stringify(tool?._meta)}`);
say(`create_file_from_path input: required ${JSON.stringify(tool?.inputSchema.required)}, properties ${JSON.stringify(Object.keys(tool?.inputSchema.properties ?? {}))}`);
check('create_file_from_path is listed', tool !== undefined);
check('create_file keeps its own name beside it', listed.tools.some((t) => t.name === 'create_file'));
check('tools/list returns 52 tools (13 tools and 39 methods)', listed.tools.length === 52, `${listed.tools.length}`);
check('get_start_page_token, list_changes, watch_changes, watch_file, and stop_channel, merged from main, are listed beside it', ['get_start_page_token', 'list_changes', 'watch_changes', 'watch_file', 'stop_channel'].every((n) => listed.tools.some((t) => t.name === n)));
say(`initialize instructions mention create_file_from_path: ${(a.getInstructions() ?? '').includes('create_file_from_path')}; watch_changes: ${(a.getInstructions() ?? '').includes('watch_changes')}`);
check('the served instructions name create_file_from_path and the watch methods', ['create_file_from_path', 'watch_changes', 'stop_channel'].every((n) => (a.getInstructions() ?? '').includes(n)));
check('every tool name is unique', new Set(listed.tools.map((t) => t.name)).size === listed.tools.length);

// The descriptor check must be able to see an open file: this process opens one and looks.
const probeFd = openSync(note, 'r');
check('the open-descriptor check sees a file this script holds open', (await heldOpen(process.pid)).includes(note));
closeSync(probeFd);
check('and no longer sees it once closed', !(await heldOpen(process.pid)).includes(note));

say('', '### Antecedent: a disposable folder');
const folder = await call(a, 'create_file', { title: `issue-422-live-${stamp}`, contentMimeType: 'application/vnd.google-apps.folder' });
const folderId = folder.data.id;
const created = [];

say('', '### 1. A blob above the inline cap, default name, default MIME type, into the folder');
const big = await call(a, 'create_file_from_path', { path: blob, parents: [folderId], description: 'issue 422 live pass; disposable' });
if (big.ok) created.push(big.data.id);
check('upload succeeded', big.ok);
check('fileSize equals the local size', big.data?.fileSize === String(blobSize), `${big.data?.fileSize} vs ${blobSize}`);
check('title defaults to the basename', big.data?.title === 'issue-422-blob.bin', big.data?.title);
check('parentId is the folder', big.data?.parentId === folderId);
check('description is set', big.data?.description === 'issue 422 live pass; disposable');
say(`  observed: MIME type Drive assigned with mimeType omitted: ${big.data?.mimeType}`);
const bigRev = await call(a, 'list_revisions', { fileId: big.data.id });
const head = bigRev.data?.revisions?.at(-1);
check('head revision md5Checksum equals the local md5', head?.md5Checksum === blobMd5, `${head?.md5Checksum} vs ${blobMd5}`);
check('head revision size equals the local size', head?.size === String(blobSize), `${head?.size}`);
const bigMeta = await call(a, 'get_file_metadata', { fileId: big.data.id });
check('get_file_metadata reads the same file back', bigMeta.data?.fileSize === String(blobSize) && bigMeta.data?.parentId === folderId);

say('', '### 2. A small file with name and mimeType: stored as uploaded, not converted');
const small = await call(a, 'create_file_from_path', { path: note, name: 'issue-422-named.txt', mimeType: 'text/plain', parents: [folderId] });
if (small.ok) created.push(small.data.id);
check('title is the given name', small.data?.title === 'issue-422-named.txt');
check('mimeType stays text/plain (no conversion to a Google Doc)', small.data?.mimeType === 'text/plain', small.data?.mimeType);
check('fileSize is 20', small.data?.fileSize === '20', small.data?.fileSize);
const smallRev = await call(a, 'list_revisions', { fileId: small.data.id });
check('md5Checksum equals the local md5', smallRev.data?.revisions?.at(-1)?.md5Checksum === noteMd5);

say('', '### 3. An empty file');
const zero = await call(a, 'create_file_from_path', { path: empty, parents: [folderId] });
if (zero.ok) created.push(zero.data.id);
check('empty upload succeeded', zero.ok, zero.ok ? '' : zero.text);
check('fileSize is 0', zero.data?.fileSize === '0', zero.data?.fileSize);

say('', '### 4. Refusals: each must be an error, and none may create a file');
const refusals = [
  ['a relative path', { path: 'files/issue-422-note.txt', parents: [folderId] }, /absolute/],
  ["the account's token file", { path: tokenPath, parents: [folderId] }, /credentials/],
  ['a symlink alias to the token file', { path: alias, parents: [folderId] }, /credentials/],
  ['a directory', { path: files, parents: [folderId] }, /not a regular file/],
  ['a missing file', { path: path.join(files, 'no-such-file.bin'), parents: [folderId] }, /ENOENT|no such file/i],
  ['a Google Workspace mimeType', { path: note, mimeType: 'application/vnd.google-apps.document', parents: [folderId] }, /Google Workspace/],
  ['two parents', { path: note, parents: [folderId, folderId] }, /./],
  ['an unknown key', { path: note, parents: [folderId], base64Content: 'aGk=' }, /./],
];
for (const [label, args, expected] of refusals) {
  const refused = await call(a, 'create_file_from_path', args);
  if (refused.ok) created.push(refused.data.id);
  check(`${label} is refused`, !refused.ok && expected.test(refused.text));
}
const pipeA = await fifoRefusal(a, fifo, { parents: [folderId] });
if (pipeA.id) created.push(pipeA.id);
check('a FIFO with no writer is refused as not a regular file', pipeA.answered && pipeA.isError && /not a regular file/.test(pipeA.text));
check('the refusal came at once, without a writer', pipeA.answered && pipeA.ms < 1000, `${pipeA.ms} ms`);
const children = await call(a, 'search_files', { query: `'${folderId}' in parents` });
const childIds = (children.data?.files ?? []).map((f) => f.id).sort();
check('the folder holds exactly the three files that succeeded', JSON.stringify(childIds) === JSON.stringify([...created].sort()), `${childIds.length} children`);
const heldA = await heldOpen(a.serverPid);
check('the server holds no descriptor open on any file it was given (three uploads, nine refusals)', heldA.length === 0, `server pid ${a.serverPid}: ${heldA.length} open under the work directory${heldA.length ? `: ${heldA.join(', ')}` : ''}`);
await a.close();

// ================= Server B: GOOGLE_MCP_FILES_DIR set
say('', `## Server B: same build, GOOGLE_MCP_FILES_DIR=${files}`);
const b = await connect({ GOOGLE_MCP_FILES_DIR: files });
const escapes = [
  ['a path outside the directory', outside],
  ['a ".." escape', path.join(files, '..', 'outside.txt').replace(`${workdir}/outside.txt`, `${files}/../outside.txt`)],
  ['a symlink inside that points outside', linkOut],
];
for (const [label, target] of escapes) {
  const literal = label.startsWith('a ".."') ? `${files}/../outside.txt` : target;
  const refused = await call(b, 'create_file_from_path', { path: literal, parents: [folderId] });
  if (refused.ok) created.push(refused.data.id);
  check(`${label} is refused`, !refused.ok && /outside GOOGLE_MCP_FILES_DIR/.test(refused.text));
}
const pipeB = await fifoRefusal(b, fifo, { parents: [folderId] });
if (pipeB.id) created.push(pipeB.id);
check('a FIFO inside the directory, with no writer, is refused as not a regular file', pipeB.answered && pipeB.isError && /not a regular file/.test(pipeB.text));
check('the refusal came at once, without a writer', pipeB.answered && pipeB.ms < 1000, `${pipeB.ms} ms`);
const inside = await call(b, 'create_file_from_path', { path: note, name: 'issue-422-inside.txt', parents: [folderId] });
if (inside.ok) created.push(inside.data.id);
check('a path inside the directory uploads', inside.ok && inside.data?.fileSize === '20');
say(`  observed: MIME type Drive assigned to a .txt with mimeType omitted: ${inside.data?.mimeType}`);
const childrenB = await call(b, 'search_files', { query: `'${folderId}' in parents` });
check('the folder holds exactly the four files that succeeded', JSON.stringify((childrenB.data?.files ?? []).map((f) => f.id).sort()) === JSON.stringify([...created].sort()), `${childrenB.data?.files?.length} children`);
const heldB = await heldOpen(b.serverPid);
check('the server holds no descriptor open on any file it was given', heldB.length === 0, `server pid ${b.serverPid}: ${heldB.length} open under the work directory`);

// ================= Cleanup: delete everything this pass made, then confirm it gone
say('', '## Cleanup');
for (const id of [...created, folderId]) {
  const deleted = await call(b, 'delete_file', { fileId: id });
  check(`delete_file ${id}`, deleted.ok);
}
for (const id of [...created, folderId]) {
  const gone = await call(b, 'get_file_metadata', { fileId: id });
  check(`${id} is gone`, !gone.ok && /not found|404/i.test(gone.text));
}
await b.close();
await rm(files, { recursive: true, force: true });
await rm(outside, { force: true });

say('', `## Result: ${failures.length === 0 ? 'every check passed' : `${failures.length} FAILED: ${failures.join('; ')}`}`);
process.exit(failures.length === 0 ? 0 : 1);
