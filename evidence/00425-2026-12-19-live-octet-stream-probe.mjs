// Live probe: what Drive does when update_file_from_path is given mimeType application/octet-stream,
// over stdio MCP against the built server. It follows the one failed check of live-mime-contract.mjs.
// Usage: node live-octet-stream-probe.mjs <checkout built at the head> <workdir>
// Every Drive fixture is made by this pass and permanently deleted by it; nothing else is written.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const [head, workdir] = process.argv.slice(2);
const sdk = path.join(head, 'node_modules/@modelcontextprotocol/sdk/dist/esm');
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
const md5Of = (bytes) => createHash('md5').update(bytes).digest('hex');
const rev = (dir) => execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD']).toString().trim();

const failures = [];
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};

async function connect(dir) {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [path.join(dir, 'dist/drive/index.js')],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_ACCOUNT: 'agents' },
    stderr: 'inherit',
  });
  const client = new Client({ name: 'issue-425-live-octet-stream-probe', version: '0' });
  await client.connect(transport);
  return client;
}

/** Call a tool and print the request and the answer; returns { ok, data, text, ms }. */
async function call(client, name, args) {
  const started = Date.now();
  const at = new Date(started).toISOString().slice(11);
  let result;
  try {
    result = await client.callTool({ name, arguments: args }, undefined, { timeout: 300_000 });
  } catch (error) {
    say(`> [${at}] ${name} ${JSON.stringify(args)}`, `< NO ANSWER in ${Date.now() - started} ms: ${error.message}`);
    return { ok: false, answered: false, text: String(error.message) };
  }
  const ms = Date.now() - started;
  const text = (result.content ?? []).map((c) => c.text ?? '').join('\n');
  const ok = result.isError !== true;
  say(`> [${at}] ${name} ${JSON.stringify(args)}`, `< ${ok ? 'ok' : 'isError'} in ${ms} ms: ${ok ? JSON.stringify(result.structuredContent) : text.replaceAll('\n', ' | ')}`);
  return { ok, answered: true, data: result.structuredContent, text, ms };
}
async function revisionsOf(client, fileId) {
  const listed = await call(client, 'list_revisions', { fileId });
  return (listed.data?.revisions ?? []).map((r) => ({ id: r.id, md5: r.md5Checksum, size: r.size, mimeType: r.mimeType }));
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isWorkspace = (mimeType) => String(mimeType).toLowerCase().startsWith('application/vnd.google-apps');

const files = path.join(workdir, 'files');
await rm(workdir, { recursive: true, force: true });
await mkdir(files, { recursive: true });
const stamp = new Date().toISOString();
say(`# update_file_from_path given application/octet-stream, live probe, ${stamp}`);
say(`code under test (head): ${rev(head)} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every Drive fixture below is made and removed by this pass');
say('redacted: email addresses, the account holder display name, the profile photo link, permission IDs, and the My Drive root ID');

// Each replacement sends different bytes, so every revision is told apart by its checksum.
let serial = 0;
async function localFile(label) {
  serial += 1;
  const file = path.join(files, `issue-425-${String(serial).padStart(2, '0')}.dat`);
  const bytes = Buffer.from(`issue,pass,step\n425,live,${serial} ${label} ${stamp}\n`);
  await writeFile(file, bytes);
  return { file, md5: md5Of(bytes), size: String(bytes.length) };
}

// ================= the head build
say('', '## Server H: dist/drive/index.js of the head over stdio');
const h = await connect(head);
const listed = await h.listTools();
const tool = listed.tools.find((t) => t.name === 'update_file_from_path');
say(`tools/list: ${listed.tools.length} tools`);
say(`update_file_from_path description: ${tool?.description}`);
say(`update_file_from_path mimeType field: ${tool?.inputSchema.properties.mimeType.description}`);
check('the served description states the contract (omit keeps; a given type becomes the type; other metadata is update_file)', /Omit mimeType to keep the MIME type the file has now; a given mimeType becomes the file's MIME type, so a different one changes it\./.test(tool?.description ?? '') && (tool?.description ?? '').endsWith('Other metadata changes are update_file.'));

say('', '### Antecedents: a disposable folder and two text/plain blobs, all made here');
const folder = await call(h, 'create_file', { title: `issue-425-mime-${stamp}`, contentMimeType: 'application/vnd.google-apps.folder' });
const folderId = folder.data.id;
const originalA = Buffer.from(`issue 425 MIME contract pass, blob A, ${stamp}\n`);
const originalB = Buffer.from(`issue 425 MIME contract pass, blob B, ${stamp}\n`);
const madeA = await call(h, 'create_file', { title: 'issue-425-mime-a.txt', contentMimeType: 'text/plain', textContent: originalA.toString(), parentId: folderId, disableConversionToGoogleType: true });
const madeB = await call(h, 'create_file', { title: 'issue-425-mime-b.txt', contentMimeType: 'text/plain', textContent: originalB.toString(), parentId: folderId, disableConversionToGoogleType: true });
const a = madeA.data.id;
let b = madeB.data.id;
check('blob A is a text/plain blob in the folder', madeA.data?.mimeType === 'text/plain' && madeA.data?.parentId === folderId, madeA.data?.mimeType);
check('blob B is a text/plain blob in the folder', madeB.data?.mimeType === 'text/plain' && madeB.data?.parentId === folderId, madeB.data?.mimeType);
const described = await call(h, 'update_file', { fileId: a, description: 'issue 425 MIME contract pass; disposable' });
check('blob A is given a description with update_file (to watch it through the replacements)', described.ok && described.data?.description === 'issue 425 MIME contract pass; disposable');
const revA0 = await revisionsOf(h, a);
const metaA0 = await call(h, 'get_file_metadata', { fileId: a });
check('blob A starts with one revision, of the original content', revA0.length === 1 && revA0[0].md5 === md5Of(originalA), `${revA0.length} revision(s)`);


let expectedRevisions = { [a]: 1, [b]: 1 };
/** One replacement; prints the type asked for and the types Drive reports afterwards. */
async function replace(fileId, given) {
  const local = await localFile(given ?? 'omitted');
  const before = await call(h, 'get_file_metadata', { fileId });
  const args = given === undefined ? { fileId, path: local.file } : { fileId, path: local.file, mimeType: given };
  const answer = await call(h, 'update_file_from_path', args);
  const meta = await call(h, 'get_file_metadata', { fileId });
  const revisions = await revisionsOf(h, fileId);
  expectedRevisions[fileId] += 1;
  const headRevision = revisions.at(-1);
  const sound = answer.ok && answer.data?.id === fileId && revisions.length === expectedRevisions[fileId] && headRevision?.md5 === local.md5 && headRevision?.size === local.size;
  check(`replacement with mimeType ${given === undefined ? 'omitted' : `"${given}"`}: same ID, one more revision whose md5 and size are the local file's`, sound);
  const row = { title: before.data?.title, was: before.data?.mimeType, given: given ?? '(omitted)', answered: answer.data?.mimeType, read: meta.data?.mimeType, revision: headRevision?.mimeType };
  say(`  observed: the file was ${row.was}; mimeType given ${row.given}; afterwards: answer ${row.answered}, later read ${row.read}, head revision ${row.revision}  => ${given !== undefined && row.read === given ? 'the given type became the file\'s type' : row.read === row.was ? 'THE FILE KEPT THE TYPE IT HAD' : 'ANOTHER TYPE'}`);
  return row;
}
const rows = [];
say('', '### 1. Blob A (title issue-425-mime-a.txt, created text/plain): application/octet-stream given from three different current types');
for (const given of ['application/octet-stream', 'application/pdf', 'application/octet-stream', 'image/png', 'application/octet-stream', 'binary/octet-stream', 'application/octet-stream', 'text/csv']) rows.push(await replace(a, given));

say('', '### 2. Blob B is deleted and made again as an application/octet-stream blob titled issue-425-mime-b.bin: can a file be given that type back?');
await call(h, 'delete_file', { fileId: b });
const madeBin = await call(h, 'create_file', { title: 'issue-425-mime-b.bin', contentMimeType: 'application/octet-stream', base64Content: originalB.toString('base64'), parentId: folderId, disableConversionToGoogleType: true });
b = madeBin.data.id;
expectedRevisions[b] = 1;
check('the new blob B is application/octet-stream', madeBin.data?.mimeType === 'application/octet-stream', madeBin.data?.mimeType);
for (const given of ['application/octet-stream', undefined, 'text/csv', 'application/octet-stream', undefined]) rows.push(await replace(b, given));

say('', '## Summary: file | type before | mimeType given -> answer | later get_file_metadata | head revision');
for (const r of rows) say(`  ${r.title.padEnd(21)} | ${String(r.was).padEnd(26)} | ${r.given.padEnd(26)} -> ${r.answered} | ${r.read} | ${r.revision}`);
const octet = rows.filter((r) => r.given === 'application/octet-stream');
const octetFromOther = octet.filter((r) => r.was !== 'application/octet-stream');
say(`  application/octet-stream was given ${octet.length} times; ${octetFromOther.length} of them on a file of another type; it became the file's type in ${octetFromOther.filter((r) => r.read === 'application/octet-stream').length} of those ${octetFromOther.length}, and the file kept its type in ${octetFromOther.filter((r) => r.read === r.was).length}`);
const others = rows.filter((r) => r.given !== 'application/octet-stream' && r.given !== '(omitted)');
say(`  every other given type (${others.map((r) => r.given).join(', ')}) became the file's type in ${others.filter((r) => r.read === r.given).length} of ${others.length}`);
const omitted = rows.filter((r) => r.given === '(omitted)');
say(`  with mimeType omitted the file kept its type in ${omitted.filter((r) => r.read === r.was).length} of ${omitted.length}`);
check('the documented rule holds for application/octet-stream: given on a file of another type, it becomes the file\'s type', octetFromOther.every((r) => r.read === 'application/octet-stream'), `${octetFromOther.filter((r) => r.read === 'application/octet-stream').length} of ${octetFromOther.length}`);

say('', '### Cleanup: permanently delete both blobs and the folder, then read each back');
const children = await call(h, 'search_files', { query: `parentId = '${folderId}'` });
const childIds = (children.data?.files ?? []).map((f) => f.id).sort();
check('the folder holds exactly the two blobs: no replacement made another file', same(childIds, [a, b].sort()), `${childIds.length} children`);
for (const id of [a, b, folderId]) {
  const deleted = await call(h, 'delete_file', { fileId: id });
  check(`delete_file ${id}`, deleted.ok);
}
for (const id of [a, b, folderId]) {
  const gone = await call(h, 'get_file_metadata', { fileId: id });
  check(`${id} is not found`, !gone.ok && /not found/i.test(gone.text));
}
const leftovers = await call(h, 'search_files', { query: "title contains 'issue-425'" });
check('no file titled issue-425 remains in the account', (leftovers.data?.files ?? []).length === 0, `${(leftovers.data?.files ?? []).length} found`);
const leftoversTrashed = await call(h, 'search_files', { query: "title contains 'issue-425' and trashed = true" });
check('and none in the trash', (leftoversTrashed.data?.files ?? []).length === 0, `${(leftoversTrashed.data?.files ?? []).length} found`);
await h.close();
await rm(workdir, { recursive: true, force: true });

say('', `## ${failures.length === 0 ? 'verdict PASS' : `verdict FAIL: ${failures.length} check(s) failed`}`);
for (const failure of failures) say(`  failed: ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
