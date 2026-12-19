// Live pass for download_file and get_operation over stdio MCP, against the built server.
// Usage: node live-mcp-pass.mjs <checkout with dist built from the head> <workdir in a temporary directory>
// Every Drive fixture is made by this pass and permanently deleted by it; nothing else in the
// account is written. The pass refuses to start if a file titled issue-424 already exists.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, open, readdir, readFile, readlink, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [worktree, workdir] = process.argv.slice(2);
const sdk = path.join(worktree, 'node_modules/@modelcontextprotocol/sdk/dist/esm');
const { Client } = await import(path.join(sdk, 'client/index.js'));
const { StdioClientTransport } = await import(path.join(sdk, 'client/stdio.js'));

const redact = (text) =>
  text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/"(displayName|lastModifyingUserName)":"[^"]*"/g, '"$1":"<redacted>"')
    .replace(/"photoLink":"[^"]*"/g, '"photoLink":"<redacted>"')
    .replace(/"permissionId":"[^"]*"/g, '"permissionId":"<redacted>"')
    .replace(/0A[\w-]{11}Uk9PVA/g, '<my-drive-root>')
    // An operation name is a long opaque handle; the transcript keeps its first 12 characters.
    .replace(/AVCC[\w-]{40,}={0,2}/g, (name) => `${name.slice(0, 12)}...<operation name, ${name.length} characters>`)
    .replaceAll(os.homedir(), '~');
const say = (...lines) => console.log(redact(lines.join('\n')));
const digest = (file, algorithm) =>
  new Promise((resolve, reject) => {
    const hash = createHash(algorithm);
    createReadStream(file).on('data', (d) => hash.update(d)).on('end', () => resolve(hash.digest('hex'))).on('error', reject);
  });
const sha256 = (file) => digest(file, 'sha256');
const md5 = (file) => digest(file, 'md5');
const md5Of = (bytes) => createHash('md5').update(bytes).digest('hex');
const sha256Of = (bytes) => createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const head = async (file, length) => {
  const handle = await open(file, 'r');
  const { buffer } = await handle.read(Buffer.alloc(length), 0, length, 0);
  await handle.close();
  return buffer;
};

const failures = [];
let passed = 0;
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (ok) passed += 1;
  else failures.push(label);
};

async function connect(extraEnv) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_ACCOUNT: 'agents', ...extraEnv };
  const transport = new StdioClientTransport({ command: 'node', args: [path.join(worktree, 'dist/drive/index.js')], env, stderr: 'inherit' });
  const client = new Client({ name: 'issue-424-live-pass', version: '0' });
  await client.connect(transport);
  client.serverPid = transport.pid;
  return client;
}

/** Descriptors the server process holds open on anything under the pass's work directory. */
async function heldOpen(pid) {
  const held = [];
  for (const fd of await readdir(`/proc/${pid}/fd`)) {
    const target = await readlink(`/proc/${pid}/fd/${fd}`).catch(() => '');
    if (target.startsWith(`${workdir}/`)) held.push(target);
  }
  return held;
}

/** Call a tool and print the request and the answer; returns { ok, data, text, ms }. */
async function call(client, name, args, timeout = 900_000) {
  const started = Date.now();
  const at = new Date(started).toISOString().slice(11);
  let result;
  try {
    result = await client.callTool({ name, arguments: args }, undefined, { timeout });
  } catch (error) {
    const ms = Date.now() - started;
    say(`> [${at}] ${name} ${JSON.stringify(args)}`, `< NO ANSWER in ${ms} ms: ${error.message}`);
    return { ok: false, answered: false, text: String(error.message), ms };
  }
  const ms = Date.now() - started;
  const text = (result.content ?? []).map((c) => c.text ?? '').join('\n');
  const ok = result.isError !== true;
  const shown = ok ? JSON.stringify(result.structuredContent) : text;
  say(`> [${at}] ${name} ${JSON.stringify(args)}`, `< ${ok ? 'ok' : 'isError'} in ${ms} ms: ${shown.length > 1500 ? `${shown.slice(0, 1500)}... <${shown.length} characters>` : shown}`);
  return { ok, answered: true, data: result.structuredContent, text, ms };
}

/**
 * Follow a download to its end the way the served description says: while done is false, check
 * that nothing is at savePath, wait (10 seconds first, then doubling), and call get_operation.
 */
async function follow(client, first, savePath) {
  let state = first;
  let wait = 10_000;
  let polls = 0;
  let pendingSeen = 0;
  while (state.ok && state.data?.done === false && polls < 10) {
    pendingSeen += 1;
    check(`pending answer ${pendingSeen} is exactly { name, done: false }`, same(Object.keys(state.data).sort(), ['done', 'name']) && typeof state.data.name === 'string' && state.data.name.length > 0);
    check(`while the operation is pending, nothing is at savePath`, !existsSync(savePath));
    say(`  waiting ${wait / 1000} s before get_operation`);
    await delay(wait);
    wait = Math.min(wait * 2, 80_000);
    polls += 1;
    state = await call(client, 'get_operation', { name: state.data.name, savePath });
  }
  return { state, polls, pendingSeen };
}

/** A saved file against its receipt: the path, the size on disk, and no stray file beside it. */
async function receiptHolds(label, data, savePath) {
  const onDisk = existsSync(savePath) ? (await stat(savePath)).size : -1;
  check(`${label}: done is true, with a file receipt and no error`, data?.done === true && data.file !== undefined && data.error === undefined);
  check(`${label}: the receipt's path is the savePath, and its size is the size on disk`, data?.file?.path === savePath && data?.file?.size === onDisk, `${data?.file?.size} bytes`);
  const strays = (await readdir(path.dirname(savePath))).filter((n) => n.startsWith('.google-mcp-') || n.endsWith('.part'));
  check(`${label}: no partial file is left beside it`, strays.length === 0, strays.join(', '));
}

const files = path.join(workdir, 'files');
const out = path.join(files, 'out');
await rm(workdir, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const stamp = new Date().toISOString();
say(`# download_file and get_operation live pass, ${stamp}`);
say(`code under test: ${execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every Drive fixture below is made and removed by this pass');
say('redacted: email addresses, the account holder display name, the profile photo link, permission IDs, the My Drive root ID, and the home directory; operation names are shortened to their first 12 characters');

// ---- fixtures on disk
const CAP = 25 * 1024 * 1024;
const BIG = 26 * 1024 * 1024; // 27262976 bytes, the size the unit tests use for "over the cap"
const big = path.join(files, 'issue-424-big.txt');
// Text, so read_file_content treats the file as readable and its cap is what refuses it.
execFileSync('sh', ['-c', `head -c ${BIG} /dev/urandom | base64 -w 76 | head -c ${BIG} > '${big}'`]);
const bigSize = (await stat(big)).size;
const bigSha = await sha256(big);
const bigMd5 = await md5(big);
say('', '## Local fixture', `big ${big}: ${bigSize} bytes of base64 text (the inline cap is 25 MiB = ${CAP}), sha256 ${bigSha}, md5 ${bigMd5}`);

// ================= Server A: no GOOGLE_MCP_FILES_DIR
say('', '## Server A: dist/drive/index.js over stdio, GOOGLE_MCP_FILES_DIR unset');
const a = await connect({});
const listed = await a.listTools();
const start = listed.tools.find((t) => t.name === 'download_file');
const read = listed.tools.find((t) => t.name === 'get_operation');
say(`tools/list: ${listed.tools.length} tools`);
for (const tool of [start, read]) {
  say(`${tool?.name} annotations: ${JSON.stringify(tool?.annotations)}`);
  say(`${tool?.name} _meta: ${JSON.stringify(tool?._meta)}`);
  say(`${tool?.name} input: required ${JSON.stringify(tool?.inputSchema.required)}, properties ${JSON.stringify(Object.keys(tool?.inputSchema.properties ?? {}))}, additionalProperties ${JSON.stringify(tool?.inputSchema.additionalProperties)}`);
  say(`${tool?.name} output: required ${JSON.stringify(tool?.outputSchema?.required)}, properties ${JSON.stringify(Object.keys(tool?.outputSchema?.properties ?? {}))}`);
  say(`${tool?.name} description: ${tool?.description}`);
}
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
check('tools/list returns 55 tools (13 tools and 42 methods), each name unique', listed.tools.length === 55 && new Set(listed.tools.map((t) => t.name)).size === 55, `${listed.tools.length}`);
check('download_file is listed: input fileId, mimeType, revisionId, savePath; fileId and savePath required; no other key allowed', same(start?.inputSchema.required, ['fileId', 'savePath']) && same(Object.keys(start?.inputSchema.properties ?? {}), ['fileId', 'mimeType', 'revisionId', 'savePath']) && start?.inputSchema.additionalProperties === false);
check('get_operation is listed: input name, savePath; both required; no other key allowed', same(read?.inputSchema.required, ['name', 'savePath']) && same(Object.keys(read?.inputSchema.properties ?? {}), ['name', 'savePath']) && read?.inputSchema.additionalProperties === false);
check('both return name, done, error, and file, with name and done required', [start, read].every((t) => same(t?.outputSchema?.required, ['name', 'done']) && same(Object.keys(t?.outputSchema?.properties ?? {}), ['name', 'done', 'error', 'file'])));
check('both are annotated read-only, not destructive, idempotent, closed-world', same(start?.annotations, readOnly) && same(read?.annotations, readOnly));
check('their sources are the files.download and operations.get reference pages', start?._meta?.['com.simiancraft.google-mcp/source'] === 'https://developers.google.com/workspace/drive/api/reference/rest/v3/files/download' && read?._meta?.['com.simiancraft.google-mcp/source'] === 'https://developers.google.com/workspace/drive/api/reference/rest/v3/operations/get');
check('the served instructions name download_file and get_operation', ['download_file', 'get_operation'].every((n) => (a.getInstructions() ?? '').includes(n)));

say('', '### The account before the pass');
const before = await call(a, 'search_files', { query: "title contains 'issue-424'" });
const beforeTrashed = await call(a, 'search_files', { query: "title contains 'issue-424' and trashed = true" });
if (!before.ok || !beforeTrashed.ok || (before.data?.files ?? []).length + (beforeTrashed.data?.files ?? []).length > 0) {
  say('  A file titled issue-424 already exists, or the account could not be read; this pass makes nothing and stops.');
  await a.close();
  await rm(workdir, { recursive: true, force: true });
  process.exit(2);
}
check('no file titled issue-424 exists, in or out of the trash', true);

const made = [];
/** Permanently delete everything this pass made, newest first, and read each back. */
async function cleanup(client) {
  say('', '### Cleanup: permanently delete every fixture, then read each back');
  for (const id of [...made].reverse()) {
    const deleted = await call(client, 'delete_file', { fileId: id });
    check(`delete_file ${id}`, deleted.ok);
  }
  for (const id of made) {
    const gone = await call(client, 'get_file_metadata', { fileId: id });
    check(`${id} is not found`, !gone.ok && /not found/i.test(gone.text));
  }
  const leftovers = await call(client, 'search_files', { query: "title contains 'issue-424'" });
  check('no file titled issue-424 remains in the account', leftovers.ok && (leftovers.data?.files ?? []).length === 0, `${(leftovers.data?.files ?? []).length} found`);
  const leftoversTrashed = await call(client, 'search_files', { query: "title contains 'issue-424' and trashed = true" });
  check('and none in the trash', leftoversTrashed.ok && (leftoversTrashed.data?.files ?? []).length === 0, `${(leftoversTrashed.data?.files ?? []).length} found`);
}

let b;
try {
  say('', '### Antecedents: a disposable folder, a blob over the cap, a small blob with two revisions, and a Google Doc (the Google Vids files are made in section 6)');
  const folder = await call(a, 'create_file', { title: `issue-424-live-${stamp}`, contentMimeType: 'application/vnd.google-apps.folder' });
  const folderId = folder.data.id;
  made.push(folderId);
  const bigMade = await call(a, 'create_file_from_path', { path: big, name: 'issue-424-big.txt', mimeType: 'text/plain', parents: [folderId] });
  const bigId = bigMade.data.id;
  made.push(bigId);
  check('the big blob is in Drive as text/plain with the local size', bigMade.data?.mimeType === 'text/plain' && bigMade.data?.fileSize === String(bigSize), `${bigMade.data?.mimeType}, ${bigMade.data?.fileSize} bytes`);
  const bigRevisions = await call(a, 'list_revisions', { fileId: bigId });
  check("Drive's md5Checksum for it equals the local file's md5: the source in Drive is the local source", bigRevisions.data?.revisions?.length === 1 && bigRevisions.data.revisions[0].md5Checksum === bigMd5, bigRevisions.data?.revisions?.[0]?.md5Checksum);

  const v1 = Buffer.from(`issue 424 live pass, first revision, ${stamp}\n`);
  const v2 = Buffer.from(`issue 424 live pass, second revision, longer than the first, ${stamp}\n`);
  const small = await call(a, 'create_file', { title: 'issue-424-small.bin', contentMimeType: 'application/octet-stream', base64Content: v1.toString('base64'), parentId: folderId, disableConversionToGoogleType: true });
  const smallId = small.data.id;
  made.push(smallId);
  await call(a, 'upload_file_revision', { fileId: smallId, contentMimeType: 'application/octet-stream', base64Content: v2.toString('base64') });
  const smallRevisions = (await call(a, 'list_revisions', { fileId: smallId })).data?.revisions ?? [];
  check('the small blob has two revisions, whose md5s are the two contents in order', smallRevisions.length === 2 && smallRevisions[0].md5Checksum === md5Of(v1) && smallRevisions[1].md5Checksum === md5Of(v2));

  const docText = `issue 424 live pass; a Google Doc made ${stamp}`;
  const doc = await call(a, 'create_file', { title: 'issue-424-doc', contentMimeType: 'text/plain', textContent: `${docText}\n`, parentId: folderId });
  const docId = doc.data.id;
  made.push(docId);
  check('the Doc is a Google Workspace document', doc.data?.mimeType === 'application/vnd.google-apps.document', doc.data?.mimeType);


  // ---------- 1
  say('', `### 1. Both inline tools still refuse the ${bigSize}-byte blob, and now name download_file`);
  const inlineRead = await call(a, 'read_file_content', { fileId: bigId });
  check('read_file_content refuses it with the cap and the alternative', !inlineRead.ok && inlineRead.text.includes(`File is ${bigSize} bytes; this server caps content reads at ${CAP} bytes (25 MiB). download_file saves a larger file to a local path.`));
  const inlineDownload = await call(a, 'download_file_content', { fileId: bigId });
  check('download_file_content refuses it with the cap and the alternative', !inlineDownload.ok && inlineDownload.text.includes(`File is ${bigSize} bytes; this server caps base64 downloads at ${CAP} bytes (25 MiB). download_file saves a larger file to a local path.`));
  check('neither refusal mentions the deferral issue', !/issues\/38/.test(inlineRead.text + inlineDownload.text));
  const smallRead = await call(a, 'download_file_content', { fileId: smallId });
  check('download_file_content still returns a blob under the cap inline', smallRead.ok && Buffer.from(smallRead.data?.content ?? smallRead.data?.base64Content ?? '', 'base64').equals(v2), smallRead.ok ? `keys ${Object.keys(smallRead.data ?? {}).join(', ')}` : smallRead.text);

  // ---------- 2
  say('', `### 2. download_file saves the ${bigSize}-byte blob, over the inline cap, to a local path`);
  const bigOut = path.join(out, 'big', 'issue-424-big.txt');
  const bigStart = await call(a, 'download_file', { fileId: bigId, savePath: bigOut });
  check('download_file answered with an operation', bigStart.ok && typeof bigStart.data?.name === 'string' && typeof bigStart.data?.done === 'boolean', bigStart.ok ? `done ${bigStart.data?.done}` : bigStart.text);
  say(`  observed: the start answered done ${bigStart.data?.done} in ${bigStart.ms} ms`);
  const bigEnd = await follow(a, bigStart, bigOut);
  say(`  observed: ${bigEnd.pendingSeen} pending answer(s), ${bigEnd.polls} get_operation call(s)`);
  await receiptHolds('the big blob', bigEnd.state.data, bigOut);
  check('the saved size is the source size, over the cap', existsSync(bigOut) && (await stat(bigOut)).size === bigSize && bigSize > CAP, `${bigSize} > ${CAP}`);
  check('the saved sha256 equals the source sha256', existsSync(bigOut) && (await sha256(bigOut)) === bigSha, bigSha);
  check("the saved md5 equals Drive's md5Checksum for the file", existsSync(bigOut) && (await md5(bigOut)) === bigRevisions.data?.revisions?.[0]?.md5Checksum);
  check('the answer carries no content: it is small JSON', JSON.stringify(bigEnd.state.data).length < 1000, `${JSON.stringify(bigEnd.state.data).length} characters for ${bigSize} bytes saved`);
  say(`  observed: the receipt's mimeType is ${bigEnd.state.data?.file?.mimeType}`);

  say('', '### 3. Reading a completed operation again (the description says Drive may refuse)');
  const againOut = path.join(out, 'again', 'issue-424-big.txt');
  const again = await call(a, 'get_operation', { name: bigEnd.state.data.name, savePath: againOut });
  if (again.ok) {
    say('  observed: Drive answered the completed operation again, and the content was saved a second time');
    await receiptHolds('the second read', again.data, againOut);
    check('the second save has the same sha256', (await sha256(againOut)) === bigSha);
  } else {
    say(`  observed: Drive refused to read the completed operation again: ${again.text}`);
    check('a refused read wrote nothing', !existsSync(againOut));
  }

  // ---------- 4
  say('', '### 4. revisionId: an earlier revision of a blob, and the head');
  const firstOut = path.join(out, 'revisions', 'first.bin');
  const firstStart = await call(a, 'download_file', { fileId: smallId, revisionId: smallRevisions[0]?.id, savePath: firstOut });
  const firstEnd = await follow(a, firstStart, firstOut);
  await receiptHolds('the first revision', firstEnd.state.data, firstOut);
  check('the saved bytes are the first revision, not the head', existsSync(firstOut) && (await readFile(firstOut)).equals(v1));
  const headOut = path.join(out, 'revisions', 'head.bin');
  const headStart = await call(a, 'download_file', { fileId: smallId, savePath: headOut });
  const headEnd = await follow(a, headStart, headOut);
  await receiptHolds('the head', headEnd.state.data, headOut);
  check('with no revisionId the saved bytes are the head revision', existsSync(headOut) && (await readFile(headOut)).equals(v2));
  say('  a second download to the same savePath replaces the file only with whole content:');
  const replaceStart = await call(a, 'download_file', { fileId: smallId, revisionId: smallRevisions[0]?.id, savePath: headOut });
  const replaceEnd = await follow(a, replaceStart, headOut);
  await receiptHolds('the replacement', replaceEnd.state.data, headOut);
  check('the file at that path now holds the first revision', (await readFile(headOut)).equals(v1));

  // ---------- 5
  say('', '### 5. A Google Doc: the default type, and two named with mimeType');
  const docDefaultOut = path.join(out, 'doc', 'default');
  const docDefault = await follow(a, await call(a, 'download_file', { fileId: docId, savePath: docDefaultOut }), docDefaultOut);
  await receiptHolds('the Doc, default type', docDefault.state.data, docDefaultOut);
  say(`  observed: with no mimeType, the Doc is saved as ${docDefault.state.data?.file?.mimeType}; its first bytes are ${JSON.stringify((await head(docDefaultOut, 4)).toString('latin1'))}`);
  const docPdfOut = path.join(out, 'doc', 'doc.pdf');
  const docPdf = await follow(a, await call(a, 'download_file', { fileId: docId, mimeType: 'application/pdf', savePath: docPdfOut }), docPdfOut);
  await receiptHolds('the Doc as PDF', docPdf.state.data, docPdfOut);
  check('mimeType application/pdf saves a PDF, and the receipt says so', docPdf.state.data?.file?.mimeType === 'application/pdf' && (await head(docPdfOut, 5)).toString('latin1') === '%PDF-');
  const docTextOut = path.join(out, 'doc', 'doc.txt');
  const docTxt = await follow(a, await call(a, 'download_file', { fileId: docId, mimeType: 'text/plain', savePath: docTextOut }), docTextOut);
  await receiptHolds('the Doc as text', docTxt.state.data, docTextOut);
  check("mimeType text/plain saves the Doc's text, and the receipt says text/plain", docTxt.state.data?.file?.mimeType === 'text/plain' && (await readFile(docTextOut, 'utf8')).includes(docText));

  // ---------- 6
  say('', '### 6. Google Vids files: the video, started the moment each file exists');
  say('  Up to three files are made, each downloaded at once; the section stops at the first start Drive answers as pending.');
  let pendingStarts = 0;
  for (let attempt = 1; attempt <= 3 && pendingStarts === 0; attempt += 1) {
    const vid = await call(a, 'create_file', { title: `issue-424-vid-${attempt}`, contentMimeType: 'application/vnd.google-apps.vid', parentId: folderId });
    const vidId = vid.data?.id;
    if (vidId) made.push(vidId);
    check(`Vids file ${attempt} is a Google Vids file`, vid.data?.mimeType === 'application/vnd.google-apps.vid', vid.data?.mimeType ?? vid.text);
    if (!vidId) break;
    const vidOut = path.join(out, 'vid', `issue-424-vid-${attempt}.mp4`);
    const vidStart = await call(a, 'download_file', { fileId: vidId, savePath: vidOut });
    check(`Vids file ${attempt}: download_file answered with an operation`, vidStart.ok && typeof vidStart.data?.name === 'string', vidStart.ok ? `done ${vidStart.data?.done}` : vidStart.text);
    say(`  observed: the start answered done ${vidStart.data?.done} in ${vidStart.ms} ms`);
    if (vidStart.data?.done === false) pendingStarts += 1;
    const vidEnd = await follow(a, vidStart, vidOut);
    say(`  observed: ${vidEnd.pendingSeen} pending answer(s), ${vidEnd.polls} get_operation call(s) until done`);
    await receiptHolds(`Vids file ${attempt}`, vidEnd.state.data, vidOut);
    check(`Vids file ${attempt}: the receipt says video/mp4, and the file is an MP4 (ftyp at byte 4)`, vidEnd.state.data?.file?.mimeType === 'video/mp4' && existsSync(vidOut) && (await head(vidOut, 8)).subarray(4).toString('latin1') === 'ftyp', vidEnd.state.data?.file?.mimeType);
  }
  say(`  observed: ${pendingStarts === 0 ? 'Drive answered every start already done; no pending operation was seen in this pass' : 'Drive answered a start as pending, and get_operation followed it to done'}`);
  say('  not compared with a source: Drive renders the video, so there are no source bytes to compare');

  // ---------- 7
  say('', '### 7. Refused destinations: each is an error, and nothing is written');
  const configProbe = path.join(os.homedir(), '.google-mcp', 'issue-424-refused', 'never.bin');
  const refusedOut = path.join(out, 'refused');
  await mkdir(refusedOut, { recursive: true });
  const refusals = [
    ['download_file: a relative savePath', 'download_file', { fileId: smallId, savePath: 'files/out/relative.bin' }, /absolute path/],
    ['download_file: no savePath', 'download_file', { fileId: smallId }, /savePath/],
    ['download_file: an unknown key', 'download_file', { fileId: smallId, savePath: path.join(refusedOut, 'x.bin'), acknowledgeAbuse: true }, /./],
    ["download_file: a path inside the suite's config directory", 'download_file', { fileId: smallId, savePath: configProbe }, /may not reach the suite's credentials/],
    ['download_file: a directory', 'download_file', { fileId: smallId, savePath: refusedOut }, /it is a directory, and savePath must name a file/],
    ['get_operation: a relative savePath', 'get_operation', { name: bigEnd.state.data.name, savePath: 'relative.bin' }, /absolute path/],
    ['get_operation: no savePath', 'get_operation', { name: bigEnd.state.data.name }, /savePath/],
    ['get_operation: an empty name', 'get_operation', { name: '', savePath: path.join(refusedOut, 'x.bin') }, /name/],
    ["get_operation: a path inside the suite's config directory", 'get_operation', { name: bigEnd.state.data.name, savePath: configProbe }, /may not reach the suite's credentials/],
    ['get_operation: a directory', 'get_operation', { name: bigEnd.state.data.name, savePath: refusedOut }, /it is a directory, and savePath must name a file/],
  ];
  for (const [label, tool, args, expected] of refusals) {
    const refused = await call(a, tool, args);
    check(`${label} is refused`, !refused.ok && expected.test(refused.text));
  }
  check('nothing was written by the refused calls', (await readdir(refusedOut)).length === 0 && !existsSync(path.dirname(configProbe)) && !existsSync(path.join(workdir, 'relative.bin')));

  // ---------- 8
  say('', '### 8. What Drive answers when a download cannot be made (observations; nothing may be written)');
  const errorOut = path.join(out, 'errors');
  await mkdir(errorOut, { recursive: true });
  const attempts = [
    ['a file ID that does not exist', 'download_file', { fileId: `${smallId.slice(0, -4)}ZZZZ` }],
    ['a folder', 'download_file', { fileId: folderId }],
    ['a blob with a mimeType (documented for Google Workspace documents only)', 'download_file', { fileId: smallId, mimeType: 'application/pdf' }],
    ['a blob with a revisionId that does not exist', 'download_file', { fileId: smallId, revisionId: 'no-such-revision' }],
    ['a Doc with a mimeType it cannot be exported to', 'download_file', { fileId: docId, mimeType: 'video/mp4' }],
    ['an operation name that does not exist', 'get_operation', { name: 'issue-424-no-such-operation' }],
  ];
  const kinds = { 'a done operation carrying an error (a result)': 0, 'a done operation whose content request then failed (an error naming the operation)': 0, 'a refusal of the call itself': 0, 'something else': 0 };
  let index = 0;
  for (const [label, tool, args] of attempts) {
    index += 1;
    const target = path.join(errorOut, `attempt-${index}.bin`);
    const first = await call(a, tool, { ...args, savePath: target });
    const { state } = await follow(a, first, target);
    const kind =
      state.ok && state.data?.done === true && state.data.error !== undefined
        ? 'a done operation carrying an error (a result)'
        : !state.ok && /is done, but its content was not saved; get_operation with that name tries again\./.test(state.text)
          ? 'a done operation whose content request then failed (an error naming the operation)'
          : !state.ok
            ? 'a refusal of the call itself'
            : 'something else';
    kinds[kind] += 1;
    say(`  observed, ${label}: ${kind}`);
    check(`${label}: no receipt, and nothing written`, (!state.ok || state.data?.file === undefined) && !existsSync(target));
  }
  for (const [kind, count] of Object.entries(kinds)) say(`  observed: ${count} of these ${attempts.length} ended as ${kind}`);
  check('the errors directory is empty', (await readdir(errorOut)).length === 0);

  // ---------- 9
  say('', '### 9. The server holds no file open, and the folder holds only the fixtures');
  const heldA = await heldOpen(a.serverPid);
  check('the server holds no descriptor open on any file it wrote', heldA.length === 0, `server pid ${a.serverPid}: ${heldA.length} open under the work directory`);
  const children = await call(a, 'search_files', { query: `parentId = '${folderId}'` });
  const childIds = (children.data?.files ?? []).map((f) => f.id).sort();
  check('the folder holds exactly the fixtures this pass made: no download made a file in Drive', same(childIds, made.filter((id) => id !== folderId).sort()), `${childIds.length} children`);
  const bigAfter = await call(a, 'list_revisions', { fileId: bigId });
  const smallAfter = await call(a, 'list_revisions', { fileId: smallId });
  check('the downloads wrote no revision: the big blob still has one, the small blob two, with the same ids', same(bigAfter.data?.revisions?.map((r) => r.id), bigRevisions.data?.revisions?.map((r) => r.id)) && same(smallAfter.data?.revisions?.map((r) => r.id), smallRevisions.map((r) => r.id)));
  await a.close();

  // ================= Server B: GOOGLE_MCP_FILES_DIR set
  say('', `## Server B: same build, GOOGLE_MCP_FILES_DIR=${out}`);
  b = await connect({ GOOGLE_MCP_FILES_DIR: out });
  const outside = path.join(workdir, 'outside.bin');
  for (const [label, target] of [['a path outside the directory', outside], ['a ".." escape', `${out}/../../outside.bin`]]) {
    const refusedStart = await call(b, 'download_file', { fileId: smallId, savePath: target });
    check(`download_file: ${label} is refused`, !refusedStart.ok && /outside GOOGLE_MCP_FILES_DIR/.test(refusedStart.text));
    const refusedRead = await call(b, 'get_operation', { name: bigEnd.state.data.name, savePath: target });
    check(`get_operation: ${label} is refused`, !refusedRead.ok && /outside GOOGLE_MCP_FILES_DIR/.test(refusedRead.text));
  }
  check('nothing was written outside the directory', !existsSync(outside));
  const insideOut = path.join(out, 'inside', 'head.bin');
  const insideEnd = await follow(b, await call(b, 'download_file', { fileId: smallId, savePath: insideOut }), insideOut);
  await receiptHolds('a path inside the directory', insideEnd.state.data, insideOut);
  check('it holds the head revision', existsSync(insideOut) && (await readFile(insideOut)).equals(v2), sha256Of(v2).slice(0, 16));
} catch (error) {
  say(`  the pass stopped early: ${error.message}`);
  failures.push('the pass ran to its end');
} finally {
  // Cleanup runs on its own connection, whatever state the pass left the others in.
  await a.close().catch(() => undefined);
  await b?.close().catch(() => undefined);
  const c = await connect({});
  await cleanup(c).catch((error) => {
    say(`  cleanup threw: ${error.message}`);
    failures.push('cleanup');
  });
  await c.close().catch(() => undefined);
  await rm(workdir, { recursive: true, force: true });
}

say('', `## ${failures.length === 0 ? `verdict PASS: ${passed} checks` : `verdict FAIL: ${failures.length} of ${passed + failures.length} checks failed`}`);
for (const failure of failures) say(`  failed: ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
