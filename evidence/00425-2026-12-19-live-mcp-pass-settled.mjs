// Live pass for update_file_from_path over stdio MCP, against the built server.
// Usage: node live-mcp-pass.mjs <checkout with dist built from the head> <workdir>
// Every Drive fixture is made by this pass and permanently deleted by it; nothing else is written.
// This is live-mcp-pass.mjs with two changes: every call line carries its wall-clock time, and the
// Google Doc's metadata is read until it holds still before the refusals, because Drive goes on
// changing a converted Doc's fileSize and modifiedTime for a moment after create_file answers.
import { createHash } from 'node:crypto';
import { closeSync, constants, createReadStream, openSync } from 'node:fs';
import { mkdir, readdir, readlink, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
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
    .replaceAll(os.homedir(), '~');
const say = (...lines) => console.log(redact(lines.join('\n')));
const md5 = (file) =>
  new Promise((resolve, reject) => {
    const hash = createHash('md5');
    createReadStream(file).on('data', (d) => hash.update(d)).on('end', () => resolve(hash.digest('hex'))).on('error', reject);
  });
const md5Of = (bytes) => createHash('md5').update(bytes).digest('hex');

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
  const client = new Client({ name: 'issue-425-live-pass', version: '0' });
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

/** Long strings (the 35 MB of base64) are printed by length, not in full. */
const shown = (args) =>
  JSON.stringify(args, (_key, value) =>
    typeof value === 'string' && value.length > 400 ? `<${value.length} characters of base64>` : value,
  );

/** Call a tool and print the request and the answer; returns { ok, data, text, ms }. */
async function call(client, name, args, timeout = 900_000) {
  const started = Date.now();
  const at = new Date(started).toISOString().slice(11);
  let result;
  try {
    result = await client.callTool({ name, arguments: args }, undefined, { timeout });
  } catch (error) {
    const ms = Date.now() - started;
    say(`> [${at}] ${name} ${shown(args)}`, `< NO ANSWER in ${ms} ms: ${error.message}`);
    return { ok: false, answered: false, text: String(error.message), ms };
  }
  const ms = Date.now() - started;
  const text = (result.content ?? []).map((c) => c.text ?? '').join('\n');
  const ok = result.isError !== true;
  say(`> [${at}] ${name} ${shown(args)}`, `< ${ok ? 'ok' : 'isError'} in ${ms} ms: ${ok ? JSON.stringify(result.structuredContent) : text}`);
  return { ok, answered: true, data: result.structuredContent, text, ms };
}

/** The file's revisions, oldest first, as `id md5 size mimeType`, with one list_revisions call. */
async function revisionsOf(client, fileId) {
  const listed = await call(client, 'list_revisions', { fileId });
  return (listed.data?.revisions ?? []).map((r) => ({ id: r.id, md5: r.md5Checksum, size: r.size, mimeType: r.mimeType }));
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Read a file's metadata once a second, one line per read, until its modifiedTime and fileSize
 * have held still for `quiet` ms. No call but get_file_metadata is made while this runs.
 */
async function settle(client, fileId, quiet = 6_000) {
  const read = async () => {
    const at = new Date().toISOString().slice(11);
    const { structuredContent: data } = await client.callTool({ name: 'get_file_metadata', arguments: { fileId } });
    say(`  [${at}] get_file_metadata ${fileId}: modifiedTime ${data?.modifiedTime}, fileSize ${data?.fileSize}`);
    return data;
  };
  let last = await read();
  let moves = 0;
  let heldSince = Date.now();
  const deadline = Date.now() + 60_000;
  while (Date.now() - heldSince < quiet && Date.now() < deadline) {
    await delay(1_000);
    const next = await read();
    if (next?.modifiedTime !== last?.modifiedTime || next?.fileSize !== last?.fileSize) {
      moves += 1;
      heldSince = Date.now();
      say(`     moved with nothing but reads made against it: modifiedTime ${last?.modifiedTime} -> ${next?.modifiedTime}, fileSize ${last?.fileSize} -> ${next?.fileSize}`);
    }
    last = next;
  }
  return { data: last, moves, held: Date.now() - heldSince >= quiet };
}

const files = path.join(workdir, 'files');
await rm(workdir, { recursive: true, force: true });
await mkdir(files, { recursive: true });
const stamp = new Date().toISOString();
say(`# update_file_from_path live pass, ${stamp}`);
say(`code under test: ${execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every Drive fixture below is made and removed by this pass');
say('redacted: email addresses, the account holder display name, the profile photo link, permission IDs, and the My Drive root ID');

// ---- fixtures on disk
const CAP = 25 * 1024 * 1024;
const big = path.join(files, 'issue-425-big.bin');
execFileSync('sh', ['-c', `head -c ${CAP + 1} /dev/urandom > '${big}'`]);
const bigSize = (await stat(big)).size;
const bigMd5 = await md5(big);
const note = path.join(files, 'issue-425-note.csv');
await writeFile(note, 'issue,pass\n425,live\n');
const noteSize = (await stat(note)).size;
const noteMd5 = await md5(note);
const second = path.join(files, 'issue-425-second.bin');
execFileSync('sh', ['-c', `head -c 300000 /dev/urandom > '${second}'`]);
const secondMd5 = await md5(second);
const empty = path.join(files, 'issue-425-empty.bin');
await writeFile(empty, '');
const outside = path.join(workdir, 'outside.txt');
await writeFile(outside, 'outside the files directory\n');
const tokenPath = path.join(os.homedir(), '.google-mcp/tokens/agents.json');
const alias = path.join(files, 'alias-to-token.json');
await symlink(tokenPath, alias);
const linkOut = path.join(files, 'link-out.txt');
await symlink(outside, linkOut);
const fifo = path.join(files, 'issue-425-pipe');
execFileSync('mkfifo', [fifo]);
say(
  '',
  '## Local fixtures',
  `big ${big}: ${bigSize} bytes (the inline cap is 25 MiB = ${CAP}; this is one byte over), md5 ${bigMd5}`,
  `note ${note}: ${noteSize} bytes, md5 ${noteMd5}`,
  `second ${second}: 300000 bytes, md5 ${secondMd5}`,
  `empty ${empty}: 0 bytes, md5 ${md5Of(Buffer.alloc(0))}`,
  `pipe ${fifo}: a FIFO with no writer`,
);

// ================= Server A: no GOOGLE_MCP_FILES_DIR
say('', '## Server A: dist/drive/index.js over stdio, GOOGLE_MCP_FILES_DIR unset');
const a = await connect({});
const listed = await a.listTools();
const tool = listed.tools.find((t) => t.name === 'update_file_from_path');
const inline = listed.tools.find((t) => t.name === 'upload_file_revision');
say(`tools/list: ${listed.tools.length} tools`);
say(`update_file_from_path annotations: ${JSON.stringify(tool?.annotations)}`);
say(`update_file_from_path _meta: ${JSON.stringify(tool?._meta)}`);
say(`update_file_from_path input: required ${JSON.stringify(tool?.inputSchema.required)}, properties ${JSON.stringify(Object.keys(tool?.inputSchema.properties ?? {}))}, additionalProperties ${JSON.stringify(tool?.inputSchema.additionalProperties)}`);
say(`update_file_from_path description: ${tool?.description}`);
say(`upload_file_revision annotations: ${JSON.stringify(inline?.annotations)}`);
say(`upload_file_revision input: required ${JSON.stringify(inline?.inputSchema.required)}, properties ${JSON.stringify(Object.keys(inline?.inputSchema.properties ?? {}))}`);
say(`upload_file_revision description: ${inline?.description}`);
check('update_file_from_path is listed', tool !== undefined);
check('tools/list returns 54 tools (13 tools and 41 methods)', listed.tools.length === 54, `${listed.tools.length}`);
check('every tool name is unique', new Set(listed.tools.map((t) => t.name)).size === listed.tools.length);
check('update_file, upload_file_revision, and create_file_from_path keep their names beside it', ['update_file', 'upload_file_revision', 'create_file_from_path'].every((n) => listed.tools.some((t) => t.name === n)));
check('annotations are readOnly false, destructive true, idempotent false, openWorld false', same(tool?.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }));
check('its source is the files.update reference page', tool?._meta?.['com.simiancraft.google-mcp/source'] === 'https://developers.google.com/workspace/drive/api/reference/rest/v3/files/update');
check('its input is fileId, path, and optional mimeType, with no other key allowed', same(tool?.inputSchema.required, ['fileId', 'path']) && same(Object.keys(tool?.inputSchema.properties ?? {}), ['fileId', 'path', 'mimeType']) && tool?.inputSchema.additionalProperties === false);
check('the served instructions name update_file_from_path', (a.getInstructions() ?? '').includes('update_file_from_path'));

// The descriptor check must be able to see an open file: this process opens one and looks.
const probeFd = openSync(note, 'r');
check('the open-descriptor check sees a file this script holds open', (await heldOpen(process.pid)).includes(note));
closeSync(probeFd);

say('', '### Antecedents: a disposable folder, a blob, and a Google Doc, all made here');
const folder = await call(a, 'create_file', { title: `issue-425-live-${stamp}`, contentMimeType: 'application/vnd.google-apps.folder' });
const folderId = folder.data.id;
const original = Buffer.from(`issue 425 live pass, original content, ${stamp}\n`);
const made = await call(a, 'create_file', { title: 'issue-425-blob.bin', contentMimeType: 'application/octet-stream', base64Content: original.toString('base64'), parentId: folderId, disableConversionToGoogleType: true });
const fileId = made.data.id;
const doc = await call(a, 'create_file', { title: 'issue-425-doc', contentMimeType: 'text/plain', textContent: 'issue 425 live pass; a Google Doc\n', parentId: folderId });
const docId = doc.data.id;
check('the blob is a blob (application/octet-stream) in the folder', made.data?.mimeType === 'application/octet-stream' && made.data?.parentId === folderId, made.data?.mimeType);
check('the Doc is a Google Workspace file', doc.data?.mimeType === 'application/vnd.google-apps.document', doc.data?.mimeType);
const rev0 = await revisionsOf(a, fileId);
const meta0 = await call(a, 'get_file_metadata', { fileId });
say('  the Doc is read until its metadata holds still for 6 s; only then is its state before the refusals taken:');
const docSettled = await settle(a, docId);
say(`  observed: the Doc's metadata moved ${docSettled.moves} time(s) after create_file answered, before any update_file_from_path call`);
check('the Doc\'s modifiedTime and fileSize held still for 6 s before the refusals', docSettled.held, `modifiedTime ${docSettled.data?.modifiedTime}, fileSize ${docSettled.data?.fileSize}`);
const docMeta0 = await call(a, 'get_file_metadata', { fileId: docId });
check('the blob starts with one revision whose md5 is the original content', rev0.length === 1 && rev0[0].md5 === md5Of(original), `${rev0.length} revision(s), md5 ${rev0[0]?.md5}`);
say(`  before: id ${fileId}, title ${meta0.data?.title}, parentId ${meta0.data?.parentId}, mimeType ${meta0.data?.mimeType}, fileSize ${meta0.data?.fileSize}, head revision ${rev0.at(-1)?.id}, md5 ${rev0.at(-1)?.md5}, modifiedTime ${meta0.data?.modifiedTime}`);

say('', '### 1. Refusals: each must be an error, and none may change the blob or the Doc');
const refusals = [
  ['a relative path', { fileId, path: 'files/issue-425-note.csv' }, /absolute/],
  ["the account's token file", { fileId, path: tokenPath }, /may not reach the suite's credentials/],
  ['a symlink alias to the token file', { fileId, path: alias }, /may not reach the suite's credentials/],
  ['the client secret', { fileId, path: path.join(os.homedir(), '.google-mcp/client_secret.json') }, /may not reach the suite's credentials/],
  ['a directory', { fileId, path: files }, /not a regular file/],
  ['a missing file', { fileId, path: path.join(files, 'no-such-file.bin') }, /ENOENT|no such file/i],
  ['a Google Workspace mimeType', { fileId, path: note, mimeType: 'application/vnd.google-apps.document' }, /Google Workspace/],
  ['a mimeType with parameters', { fileId, path: note, mimeType: 'text/plain; charset=utf-8' }, /type\/subtype/],
  ['a metadata key (name)', { fileId, path: note, name: 'renamed.bin' }, /./],
  ['inline content (base64Content)', { fileId, path: note, base64Content: 'aGk=' }, /./],
  ['a missing fileId', { path: note }, /fileId/],
  ['an empty fileId', { fileId: '', path: note }, /fileId/],
  ['a Google Doc as the target', { fileId: docId, path: note }, /requires an existing blob file/],
  ['a folder as the target', { fileId: folderId, path: note }, /requires an existing blob file/],
  ['a file ID that does not exist', { fileId: `${fileId.slice(0, -4)}ZZZZ`, path: note }, /not found/i],
];
for (const [label, args, expected] of refusals) {
  const refused = await call(a, 'update_file_from_path', args);
  check(`${label} is refused`, !refused.ok && expected.test(refused.text));
}
const pipe = await call(a, 'update_file_from_path', { fileId, path: fifo }, 5_000);
try {
  closeSync(openSync(fifo, constants.O_WRONLY | constants.O_NONBLOCK));
  say('  afterwards: a reader was still waiting on the FIFO and was released');
} catch (error) {
  say(`  afterwards: no reader was waiting on the FIFO (${error.code})`);
}
check('a FIFO with no writer is refused as not a regular file, at once', pipe.answered && !pipe.ok && /not a regular file/.test(pipe.text) && pipe.ms < 2000, `${pipe.ms} ms`);
const rev1 = await revisionsOf(a, fileId);
const meta1 = await call(a, 'get_file_metadata', { fileId });
const docMeta1 = await call(a, 'get_file_metadata', { fileId: docId });
check('after the 16 refusals above the blob has the same single revision', same(rev1, rev0), `${rev1.length} revision(s)`);
check('and the same modifiedTime, size, title, and parent', ['modifiedTime', 'fileSize', 'title', 'parentId', 'mimeType'].every((k) => meta1.data?.[k] === meta0.data?.[k]), meta1.data?.modifiedTime);
check('the Doc has the same modifiedTime and fileSize as before the refusals', docMeta1.data?.modifiedTime === docMeta0.data?.modifiedTime && docMeta1.data?.fileSize === docMeta0.data?.fileSize, `${docMeta1.data?.modifiedTime}, fileSize ${docMeta1.data?.fileSize}`);

say('', `### 2. The replacement: ${bigSize} bytes, one byte over the inline cap, mimeType omitted`);
const replaced = await call(a, 'update_file_from_path', { fileId, path: big });
check('the call succeeded', replaced.ok, replaced.ok ? `${replaced.ms} ms` : replaced.text);
check('same file ID', replaced.data?.id === fileId, replaced.data?.id);
check('fileSize is the local size', replaced.data?.fileSize === String(bigSize), `${replaced.data?.fileSize} vs ${bigSize}`);
check('title unchanged', replaced.data?.title === meta0.data?.title, replaced.data?.title);
check('parent unchanged', replaced.data?.parentId === folderId);
check('mimeType unchanged (the type the file had)', replaced.data?.mimeType === 'application/octet-stream', replaced.data?.mimeType);
const rev2 = await revisionsOf(a, fileId);
check('the file has two revisions: the original, then a new head', rev2.length === 2 && same(rev2[0], rev0[0]) && rev2[1].id !== rev0[0].id, rev2.map((r) => r.id).join(', '));
check('the head revision md5Checksum equals the local md5 (byte identity)', rev2.at(-1)?.md5 === bigMd5, `${rev2.at(-1)?.md5} vs ${bigMd5}`);
check('the checksum changed from the original', rev2.at(-1)?.md5 !== rev0[0].md5);
check('the head revision size equals the local size', rev2.at(-1)?.size === String(bigSize), rev2.at(-1)?.size);
const meta2 = await call(a, 'get_file_metadata', { fileId });
check('get_file_metadata reads the same file back: same ID, new size, same title and parent, later modifiedTime', meta2.data?.id === fileId && meta2.data?.fileSize === String(bigSize) && meta2.data?.title === meta0.data?.title && meta2.data?.parentId === folderId && meta2.data?.modifiedTime > meta0.data?.modifiedTime, meta2.data?.modifiedTime);
check('the request and the answer carry no file data: both are small JSON', JSON.stringify({ fileId, path: big }).length < 400 && JSON.stringify(replaced.data).length < 2000, `request ${JSON.stringify({ fileId, path: big }).length} characters, answer ${JSON.stringify(replaced.data).length} characters, for ${bigSize} bytes replaced`);

say('', '### 3. upload_file_revision still uploads an inline revision under its cap');
say('  (the over-cap refusal cannot be reached through MCP: see the inline-cap probe, a separate transcript)');
const inlineText = `issue 425 live pass, inline revision, ${stamp}\n`;
const inlineRev = await call(a, 'upload_file_revision', { fileId, contentMimeType: 'text/plain', textContent: inlineText });
check('an inline revision under the cap still uploads', inlineRev.ok && typeof inlineRev.data?.id === 'string', inlineRev.ok ? '' : inlineRev.text);
const rev4 = await revisionsOf(a, fileId);
check('it is the new head, with the md5 of the inline text', rev4.length === 3 && rev4.at(-1)?.id === inlineRev.data?.id && rev4.at(-1)?.md5 === md5Of(Buffer.from(inlineText)), rev4.at(-1)?.md5);
const meta4 = await call(a, 'get_file_metadata', { fileId });
say(`  observed: after an inline text/plain revision the file's mimeType is ${meta4.data?.mimeType}`);

say('', '### 4. A second replacement by path with a mimeType that differs from the file\'s');
const typed = await call(a, 'update_file_from_path', { fileId, path: note, mimeType: 'text/csv' });
check('the call succeeded on the same ID', typed.ok && typed.data?.id === fileId, typed.ok ? '' : typed.text);
check('fileSize is the note\'s size', typed.data?.fileSize === String(noteSize), typed.data?.fileSize);
check('it stays a blob: nothing is converted to a Google Sheet', typed.ok && !String(typed.data?.mimeType).startsWith('application/vnd.google-apps'), typed.data?.mimeType);
say(`  observed: with mimeType text/csv given, the file's mimeType afterwards is ${typed.data?.mimeType} (it was ${meta4.data?.mimeType})`);
const rev5 = await revisionsOf(a, fileId);
check('a fourth revision, with the note\'s md5', rev5.length === 4 && rev5.at(-1)?.md5 === noteMd5, rev5.at(-1)?.md5);
say(`  observed: the new revision's mimeType is ${rev5.at(-1)?.mimeType}`);

say('', '### 5. A replacement with mimeType omitted keeps the type the file has now');
const kept = await call(a, 'update_file_from_path', { fileId, path: second });
check('the call succeeded on the same ID', kept.ok && kept.data?.id === fileId, kept.ok ? '' : kept.text);
check('the mimeType is the one the file had before the call', kept.data?.mimeType === typed.data?.mimeType, `${kept.data?.mimeType} (before: ${typed.data?.mimeType})`);
const rev6 = await revisionsOf(a, fileId);
check('a fifth revision, with the second file\'s md5', rev6.length === 5 && rev6.at(-1)?.md5 === secondMd5, rev6.at(-1)?.md5);

say('', '### 6. An empty file replaces the content with zero bytes');
const emptied = await call(a, 'update_file_from_path', { fileId, path: empty });
check('the call succeeded on the same ID', emptied.ok && emptied.data?.id === fileId, emptied.ok ? '' : emptied.text);
check('fileSize is 0', emptied.data?.fileSize === '0', emptied.data?.fileSize);
const rev7 = await revisionsOf(a, fileId);
check('a sixth revision, with the md5 of no bytes', rev7.length === 6 && rev7.at(-1)?.md5 === md5Of(Buffer.alloc(0)), rev7.at(-1)?.md5);

say('', '### 7. A metadata-only update_file still works and writes no revision');
const renamed = await call(a, 'update_file', { fileId, name: 'issue-425-renamed.bin', description: 'issue 425 live pass; disposable' });
check('update_file renamed and described the file', renamed.ok && renamed.data?.title === 'issue-425-renamed.bin' && renamed.data?.description === 'issue 425 live pass; disposable', renamed.ok ? renamed.data?.title : renamed.text);
check('same ID, same size, same parent', renamed.data?.id === fileId && renamed.data?.fileSize === '0' && renamed.data?.parentId === folderId);
const rev8 = await revisionsOf(a, fileId);
check('the revisions are unchanged by the metadata update', same(rev8, rev7), `${rev8.length} revisions`);
const afterRename = await call(a, 'update_file_from_path', { fileId, path: note });
check('a replacement after the rename keeps the new name and description', afterRename.ok && afterRename.data?.title === 'issue-425-renamed.bin' && afterRename.data?.description === 'issue 425 live pass; disposable', afterRename.data?.title);

say('', '### 8. Nothing else was made, and no file was left open');
const children = await call(a, 'search_files', { query: `parentId = '${folderId}'` });
const childIds = (children.data?.files ?? []).map((f) => f.id).sort();
check('the folder holds exactly the blob and the Doc: no replacement made a second file', same(childIds, [fileId, docId].sort()), `${childIds.length} children`);
const heldA = await heldOpen(a.serverPid);
check('the server holds no descriptor open on any file it was given', heldA.length === 0, `server pid ${a.serverPid}: ${heldA.length} open under the work directory${heldA.length ? `: ${heldA.join(', ')}` : ''}`);
await a.close();

// ================= Server B: GOOGLE_MCP_FILES_DIR set
say('', `## Server B: same build, GOOGLE_MCP_FILES_DIR=${files}`);
const b = await connect({ GOOGLE_MCP_FILES_DIR: files });
const revB0 = await revisionsOf(b, fileId);
const escapes = [
  ['a path outside the directory', outside],
  ['a ".." escape', `${files}/../outside.txt`],
  ['a symlink inside that points outside', linkOut],
];
for (const [label, target] of escapes) {
  const refused = await call(b, 'update_file_from_path', { fileId, path: target });
  check(`${label} is refused`, !refused.ok && /outside GOOGLE_MCP_FILES_DIR/.test(refused.text));
}
const tokenB = await call(b, 'update_file_from_path', { fileId, path: alias });
check('the token alias inside the directory is still refused as a credential', !tokenB.ok && /may not reach the suite's credentials/.test(tokenB.text));
const revB1 = await revisionsOf(b, fileId);
check('the four refusals wrote no revision', same(revB1, revB0), `${revB1.length} revisions`);
const inside = await call(b, 'update_file_from_path', { fileId, path: second });
check('a file inside the directory replaces the content', inside.ok && inside.data?.id === fileId && inside.data?.fileSize === '300000', inside.ok ? inside.data?.fileSize : inside.text);
const revB2 = await revisionsOf(b, fileId);
check('one more revision, with the second file\'s md5', revB2.length === revB1.length + 1 && revB2.at(-1)?.md5 === secondMd5, `${revB2.length} revisions`);

say('', '### Cleanup: permanently delete the blob, the Doc, and the folder, then read each back');
for (const id of [fileId, docId, folderId]) {
  const deleted = await call(b, 'delete_file', { fileId: id });
  check(`delete_file ${id}`, deleted.ok);
}
for (const id of [fileId, docId, folderId]) {
  const gone = await call(b, 'get_file_metadata', { fileId: id });
  check(`${id} is not found`, !gone.ok && /not found/i.test(gone.text));
}
const leftovers = await call(b, 'search_files', { query: "title contains 'issue-425'" });
check('no file titled issue-425 remains in the account', (leftovers.data?.files ?? []).length === 0, `${(leftovers.data?.files ?? []).length} found`);
const leftoversTrashed = await call(b, 'search_files', { query: "title contains 'issue-425' and trashed = true" });
check('and none in the trash', (leftoversTrashed.data?.files ?? []).length === 0, `${(leftoversTrashed.data?.files ?? []).length} found`);
await b.close();
await rm(workdir, { recursive: true, force: true });

say('', `## ${failures.length === 0 ? 'verdict PASS' : `verdict FAIL: ${failures.length} check(s) failed`}`);
for (const failure of failures) say(`  failed: ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
