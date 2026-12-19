// Live pass for the MIME wording of update_file_from_path at the head, over stdio MCP against the
// built server. Every statement the head serves or documents about the file's MIME type is put to
// Drive: an omitted mimeType keeps the type; a given type that differs replaces it; a given
// application/octet-stream (or binary/octet-stream) leaves the type as it is; the answer carries the
// type the file has afterwards; a Google Workspace type is refused in any letter case.
// It follows live-mime-contract.mjs and live-octet-stream-probe.mjs, whose expectations were written
// for the wording of the commit before, and adds section 6.
// Usage: node live-mime-wording.mjs <checkout built at the head> <workdir>
// Every Drive fixture is made by this pass and permanently deleted by it; nothing else is written.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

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
let passed = 0;
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (ok) passed += 1;
  else failures.push(label);
};

async function connect(dir) {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [path.join(dir, 'dist/drive/index.js')],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_ACCOUNT: 'agents' },
    stderr: 'inherit',
  });
  const client = new Client({ name: 'issue-425-live-mime-wording', version: '0' });
  await client.connect(transport);
  return client;
}

/** Long strings (base64 content) are printed by length, not in full. */
const shown = (args) => JSON.stringify(args, (_key, value) => (typeof value === 'string' && value.length > 300 ? `<${value.length} characters>` : value));

/** Call a tool and print the request and the answer; returns { ok, data, text, ms }. */
async function call(client, name, args) {
  const started = Date.now();
  const at = new Date(started).toISOString().slice(11);
  let result;
  try {
    result = await client.callTool({ name, arguments: args }, undefined, { timeout: 300_000 });
  } catch (error) {
    say(`> [${at}] ${name} ${shown(args)}`, `< NO ANSWER in ${Date.now() - started} ms: ${error.message}`);
    return { ok: false, answered: false, text: String(error.message) };
  }
  const ms = Date.now() - started;
  const text = (result.content ?? []).map((c) => c.text ?? '').join('\n');
  const ok = result.isError !== true;
  say(`> [${at}] ${name} ${shown(args)}`, `< ${ok ? 'ok' : 'isError'} in ${ms} ms: ${ok ? JSON.stringify(result.structuredContent) : text.replaceAll('\n', ' | ')}`);
  return { ok, answered: true, data: result.structuredContent, text, ms };
}
async function revisionsOf(client, fileId) {
  const listed = await call(client, 'list_revisions', { fileId });
  return (listed.data?.revisions ?? []).map((r) => ({ id: r.id, md5: r.md5Checksum, size: r.size, mimeType: r.mimeType }));
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isWorkspace = (mimeType) => String(mimeType).toLowerCase().startsWith('application/vnd.google-apps');

/** A valid one-pixel PNG of the given colour, so the bytes themselves say what they are. */
function png(r, g, b) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.from([0, r, g, b]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const files = path.join(workdir, 'files');
await rm(workdir, { recursive: true, force: true });
await mkdir(files, { recursive: true });
const stamp = new Date().toISOString();
say(`# update_file_from_path: the MIME wording at the head, live pass, ${stamp}`);
say(`code under test (head): ${rev(head)} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every Drive fixture below is made and removed by this pass');
say('redacted: email addresses, the account holder display name, the profile photo link, permission IDs, and the My Drive root ID');

// Each replacement sends different bytes, so every revision is told apart by its checksum.
let serial = 0;
async function localFile(label, bytes, extension = 'dat') {
  serial += 1;
  const file = path.join(files, `issue-425-${String(serial).padStart(2, '0')}.${extension}`);
  const content = bytes ?? Buffer.from(`issue,pass,step\n425,live,${serial} ${label} ${stamp}\n`);
  await writeFile(file, content);
  return { file, md5: md5Of(content), size: String(content.length) };
}

// ================= the head build
say('', '## Server H: dist/drive/index.js of the head over stdio');
const h = await connect(head);
const listed = await h.listTools();
const tool = listed.tools.find((t) => t.name === 'update_file_from_path');
const description = tool?.description ?? '';
const field = tool?.inputSchema.properties.mimeType.description ?? '';
say(`tools/list: ${listed.tools.length} tools`);
say(`update_file_from_path description: ${description}`);
say(`update_file_from_path mimeType field: ${field}`);
check('the served description states the contract this pass tests',
  description.includes('Omit mimeType to keep the MIME type the file has now.') &&
  description.includes("A given mimeType is sent as the content type of the new data, and Drive sets the file's MIME type from it: a different type such as text/csv replaces the file's type, while application/octet-stream leaves the type as it is.") &&
  description.includes('The returned mimeType is the type the file has afterwards.') &&
  description.endsWith('Other metadata changes are update_file.'));
check('the served mimeType field states it too',
  field.includes('When omitted, the file keeps the MIME type it has now.') &&
  field.includes("When given, Drive sets the file's MIME type from it: a different type such as text/csv replaces the current one; application/octet-stream does not, and the file keeps its type."));
check('neither says a given mimeType becomes the file\'s MIME type', !/becomes the file's MIME type/.test(description + field));

say('', '### Antecedents: a disposable folder and a text/plain blob A, made here');
const folder = await call(h, 'create_file', { title: `issue-425-mime-${stamp}`, contentMimeType: 'application/vnd.google-apps.folder' });
const folderId = folder.data.id;
const made = [folderId];
const originalA = Buffer.from(`issue 425 MIME wording pass, blob A, ${stamp}\n`);
const madeA = await call(h, 'create_file', { title: 'issue-425-mime-a.txt', contentMimeType: 'text/plain', textContent: originalA.toString(), parentId: folderId, disableConversionToGoogleType: true });
const a = madeA.data.id;
made.unshift(a);
check('blob A is a text/plain blob in the folder', madeA.data?.mimeType === 'text/plain' && madeA.data?.parentId === folderId, madeA.data?.mimeType);
const described = await call(h, 'update_file', { fileId: a, description: 'issue 425 MIME wording pass; disposable' });
check('blob A is given a description with update_file (to watch it through the replacements)', described.ok && described.data?.description === 'issue 425 MIME wording pass; disposable');
const revA0 = await revisionsOf(h, a);
const metaA0 = await call(h, 'get_file_metadata', { fileId: a });
check('blob A starts with one revision, of the original content', revA0.length === 1 && revA0[0].md5 === md5Of(originalA), `${revA0.length} revision(s)`);

say('', '### 1. A Google Workspace mimeType is refused in any letter case, and the blob is not touched');
const WORKSPACE = [
  'application/vnd.google-apps.document',
  'Application/Vnd.Google-Apps.Document',
  'APPLICATION/VND.GOOGLE-APPS.SPREADSHEET',
  'application/vnd.Google-apps.folder',
  'application/VND.google-apps.presentation',
];
const refusedFile = await localFile('refused');
for (const mimeType of WORKSPACE) {
  const refused = await call(h, 'update_file_from_path', { fileId: a, path: refusedFile.file, mimeType });
  check(`${mimeType} is refused as an invalid argument`, !refused.ok && /Invalid arguments for update_file_from_path/.test(refused.text) && /must not be a Google Workspace type/.test(refused.text));
}
const revA1 = await revisionsOf(h, a);
const metaA1 = await call(h, 'get_file_metadata', { fileId: a });
check('after the five refusals blob A has the same single revision', same(revA1, revA0), `${revA1.length} revision(s), md5 ${revA1[0]?.md5}`);
check('and the same modifiedTime, size, MIME type, title, parent, and description', ['modifiedTime', 'fileSize', 'mimeType', 'title', 'parentId', 'description'].every((k) => metaA1.data?.[k] === metaA0.data?.[k]), `${metaA1.data?.modifiedTime}, ${metaA1.data?.mimeType}`);

// One replacement. It checks what every replacement owes whatever the type does: the same ID, one
// more revision holding the local bytes, the watched metadata kept, nothing converted, and the
// answer's mimeType equal to the type read back afterwards. The caller judges the resulting type.
const expectedRevisions = { [a]: 1 };
const watched = { [a]: metaA0.data };
const rows = [];
async function replace(fileId, given, local) {
  const sent = local ?? (await localFile(given ?? 'omitted'));
  const before = await call(h, 'get_file_metadata', { fileId });
  const args = given === undefined ? { fileId, path: sent.file } : { fileId, path: sent.file, mimeType: given };
  const answer = await call(h, 'update_file_from_path', args);
  const meta = await call(h, 'get_file_metadata', { fileId });
  const revisions = await revisionsOf(h, fileId);
  expectedRevisions[fileId] += 1;
  const headRevision = revisions.at(-1);
  const label = `${before.data?.title}, ${before.data?.mimeType}, mimeType ${given === undefined ? 'omitted' : `"${given}"`}`;
  check(`${label}: same ID, one more revision whose md5 and size are the local file's, same title, parent, and description, not a Workspace type`,
    answer.ok && answer.data?.id === fileId && meta.data?.id === fileId &&
    revisions.length === expectedRevisions[fileId] && headRevision?.md5 === sent.md5 && headRevision?.size === sent.size &&
    ['title', 'parentId', 'description'].every((k) => answer.data?.[k] === watched[fileId]?.[k] && meta.data?.[k] === watched[fileId]?.[k]) &&
    !isWorkspace(answer.data?.mimeType) && !isWorkspace(meta.data?.mimeType),
    `${revisions.length} revisions`);
  check(`${label}: the returned mimeType is the type the file has afterwards (answer, later get_file_metadata, and head revision agree)`,
    typeof answer.data?.mimeType === 'string' && answer.data.mimeType === meta.data?.mimeType && answer.data.mimeType === headRevision?.mimeType,
    `answer ${answer.data?.mimeType}, read ${meta.data?.mimeType}, revision ${headRevision?.mimeType}`);
  const row = { title: before.data?.title, was: before.data?.mimeType, given: given ?? '(omitted)', answered: answer.data?.mimeType, read: meta.data?.mimeType, revision: headRevision?.mimeType };
  rows.push(row);
  return row;
}
/** A given type that differs: the wording says it replaces the file's type. */
async function becomes(fileId, given) {
  const row = await replace(fileId, given);
  check(`${row.title}: given "${given}" on a ${row.was} file, the file is ${given} afterwards`, row.was !== given && row.read === given, `was ${row.was}, afterwards ${row.read}`);
  return row;
}
/** Omitted, or one of the octet-stream spellings: the wording says the file keeps its type. */
async function keeps(fileId, given, local) {
  const row = await replace(fileId, given, local);
  check(`${row.title}: ${given === undefined ? 'mimeType omitted' : `given "${given}"`} on a ${row.was} file, the file keeps ${row.was}`, row.read === row.was, `was ${row.was}, afterwards ${row.read}`);
  return row;
}

say('', '### 2. Blob A: every statement of the wording, in turn');
say('  every file sent is a short line of CSV text, so no given type below matches the bytes');
say('  the documented pair: a text/plain file given text/csv, then mimeType omitted');
await keeps(a, 'application/octet-stream'); // from text/plain
await becomes(a, 'text/csv');
await keeps(a, undefined);
await keeps(a, 'application/octet-stream'); // from text/csv
await becomes(a, 'application/pdf');
await keeps(a, undefined);
await keeps(a, 'application/octet-stream'); // from application/pdf
await becomes(a, 'image/png');
await keeps(a, 'application/octet-stream'); // from image/png
await keeps(a, 'binary/octet-stream'); // from image/png
await becomes(a, 'application/json');
await becomes(a, 'text/html');
await becomes(a, 'application/zip');
await becomes(a, 'video/mp4');
await becomes(a, 'application/x-issue-425-made-up');
await keeps(a, undefined);
await becomes(a, 'application/vnd.google-earth.kml+xml');
await keeps(a, 'application/octet-stream'); // from kml
await becomes(a, 'text/plain');
say('  a blob type in mixed case passes the schema and is sent as given; what Drive stores is recorded here, not promised anywhere:');
const mixed = await replace(a, 'Text/CSV');
check('given "Text/CSV", the file is text/csv afterwards, in some letter case', String(mixed.read).toLowerCase() === 'text/csv', `afterwards ${mixed.read}`);

say('', '### 3. update_file does not take a MIME type');
const beforeMeta = await call(h, 'get_file_metadata', { fileId: a });
const viaUpdate = await call(h, 'update_file', { fileId: a, mimeType: 'text/plain' });
check('update_file refuses a mimeType key', !viaUpdate.ok && /Invalid arguments for update_file/.test(viaUpdate.text) && /mimeType/.test(viaUpdate.text));
const afterMeta = await call(h, 'get_file_metadata', { fileId: a });
check('blob A is unchanged by it', afterMeta.data?.mimeType === beforeMeta.data?.mimeType && afterMeta.data?.modifiedTime === beforeMeta.data?.modifiedTime, `${afterMeta.data?.mimeType}, ${afterMeta.data?.modifiedTime}`);

say('', '### 4. Blob B, made as application/octet-stream and titled issue-425-mime-b.bin: can a file be given that type back?');
const originalB = Buffer.from(`issue 425 MIME wording pass, blob B, ${stamp}\n`);
const madeB = await call(h, 'create_file', { title: 'issue-425-mime-b.bin', contentMimeType: 'application/octet-stream', base64Content: originalB.toString('base64'), parentId: folderId, disableConversionToGoogleType: true });
const b = madeB.data.id;
made.unshift(b);
expectedRevisions[b] = 1;
watched[b] = madeB.data;
check('blob B is application/octet-stream', madeB.data?.mimeType === 'application/octet-stream', madeB.data?.mimeType);
await keeps(b, undefined); // the handler sends application/octet-stream, the type the file has
await keeps(b, 'application/octet-stream');
await becomes(b, 'text/csv');
const back = await keeps(b, 'application/octet-stream');
check('so a file of another type is not set back to application/octet-stream by this method', back.was === 'text/csv' && back.read === 'text/csv', `afterwards ${back.read}`);
await keeps(b, undefined);

const summarized = [...rows];
say('', '### 5. Summary of sections 2 and 4: file | type before | mimeType given -> answer | later get_file_metadata | head revision');
for (const r of rows) say(`  ${r.title.padEnd(21)} | ${String(r.was).padEnd(36)} | ${r.given.padEnd(36)} -> ${r.answered} | ${r.read} | ${r.revision}`);
const octet = rows.filter((r) => r.given === 'application/octet-stream' && r.was !== 'application/octet-stream');
say(`  application/octet-stream was given on a file of another type ${octet.length} times (from ${[...new Set(octet.map((r) => r.was))].join(', ')}); the file kept its type in ${octet.filter((r) => r.read === r.was).length} of ${octet.length}`);
const binary = rows.filter((r) => r.given === 'binary/octet-stream');
say(`  binary/octet-stream was given ${binary.length} time(s); the file kept its type in ${binary.filter((r) => r.read === r.was).length} of ${binary.length}`);
const others = rows.filter((r) => !['application/octet-stream', 'binary/octet-stream', '(omitted)', 'Text/CSV'].includes(r.given));
say(`  the other given types (${[...new Set(others.map((r) => r.given))].join(', ')}): ${new Set(others.map((r) => r.given)).size} distinct types in ${others.length} calls; the given type became the file's type in ${others.filter((r) => r.read === r.given).length} of ${others.length}`);
const omitted = rows.filter((r) => r.given === '(omitted)');
say(`  with mimeType omitted the file kept its type in ${omitted.filter((r) => r.read === r.was).length} of ${omitted.length} (from ${[...new Set(omitted.map((r) => r.was))].join(', ')})`);
check('application/octet-stream was tried from each of the five types COVERAGE.md names',
  same([...new Set(octet.map((r) => r.was))].sort(), ['application/pdf', 'application/vnd.google-earth.kml+xml', 'image/png', 'text/csv', 'text/plain']));
check('the ten other types COVERAGE.md counts were each tried', new Set(others.map((r) => r.given)).size === 10);

// Sections 2 and 4 send CSV text, which says nothing about its own type. Section 6 sends bytes that
// do (a valid PNG, a PDF), and gives files telling titles, because Drive infers a type at create
// when a file is declared application/octet-stream: the two earlier runs of this driver observed
// image/png for PNG bytes under a .bin title, and text/csv for CSV bytes under a .csv title. If Drive
// inferred a type the same way on a replacement, "application/octet-stream leaves the type as it
// is" and "omit mimeType to keep the type" would both be false for such content.
say('', '### 6. The same statements with bytes and titles that say what the content is');
const pdf = (n) => Buffer.from(`%PDF-1.4\n% issue 425 ${n} ${stamp}\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`);
const plain = (n) => Buffer.from(`issue 425 MIME wording pass, plain bytes ${n}, ${stamp}\n`);
const csv = (n) => Buffer.from(`issue,pass,step\n425,telling,${n} ${stamp}\n`);
async function fixture(title, contentMimeType, bytes) {
  const created = await call(h, 'create_file', { title, contentMimeType, base64Content: bytes.toString('base64'), parentId: folderId, disableConversionToGoogleType: true });
  const id = created.data.id;
  made.unshift(id);
  expectedRevisions[id] = 1;
  watched[id] = created.data;
  return { id, type: created.data?.mimeType };
}
async function rename(id, title) {
  const renamed = await call(h, 'update_file', { fileId: id, name: title });
  watched[id] = renamed.data;
  say(`  observed: after update_file renamed it ${title}, the file's type is ${renamed.data?.mimeType}`);
  return renamed.data?.mimeType;
}

say('  what create_file does, recorded to show why this section exists (create_file is not part of this change):');
const sniffed = await fixture('issue-425-mime-f.bin', 'application/octet-stream', png(1, 2, 3));
say(`  observed: create_file declared application/octet-stream, titled issue-425-mime-f.bin, with PNG bytes, made a file of type ${sniffed.type}`);
const named = await fixture('issue-425-mime-g.csv', 'application/octet-stream', csv('g'));
say(`  observed: create_file declared application/octet-stream, titled issue-425-mime-g.csv, with CSV bytes, made a file of type ${named.type}`);

say('', '  6a. an application/octet-stream file titled .bin receives PNG bytes, then is renamed .png and receives more');
const c = await fixture('issue-425-mime-c.bin', 'application/octet-stream', plain('c'));
check('issue-425-mime-c.bin: the fixture is an application/octet-stream file', c.type === 'application/octet-stream', c.type);
await keeps(c.id, undefined, await localFile('omitted', png(0, 255, 0), 'png'));
await keeps(c.id, 'application/octet-stream', await localFile('application/octet-stream', png(0, 0, 255), 'png'));
await rename(c.id, 'issue-425-mime-c.png');
await keeps(c.id, undefined, await localFile('omitted', png(9, 9, 9), 'png'));
await keeps(c.id, 'application/octet-stream', await localFile('application/octet-stream', png(200, 200, 0), 'png'));
await keeps(c.id, 'binary/octet-stream', await localFile('binary/octet-stream', png(7, 70, 7), 'png'));

say('', '  6b. an application/octet-stream file titled .bin receives CSV bytes, then is renamed .csv and receives more');
const d = await fixture('issue-425-mime-d.bin', 'application/octet-stream', csv('d0'));
check('issue-425-mime-d.bin: the fixture is an application/octet-stream file', d.type === 'application/octet-stream', d.type);
await keeps(d.id, undefined, await localFile('omitted', csv('d1'), 'csv'));
await rename(d.id, 'issue-425-mime-d.csv');
await keeps(d.id, undefined, await localFile('omitted', csv('d2'), 'csv'));
await keeps(d.id, 'application/octet-stream', await localFile('application/octet-stream', csv('d3'), 'csv'));
await becomes(d.id, 'text/csv');
await keeps(d.id, undefined, await localFile('omitted', csv('d4'), 'csv'));

say('', '  6c. a text/plain file titled .txt is given application/octet-stream with PNG bytes, then with PDF bytes; then the same from application/pdf');
const e = await fixture('issue-425-mime-e.txt', 'text/plain', plain('e'));
check('issue-425-mime-e.txt: the fixture is a text/plain file', e.type === 'text/plain', e.type);
await keeps(e.id, 'application/octet-stream', await localFile('application/octet-stream', png(50, 60, 70), 'png'));
await keeps(e.id, 'application/octet-stream', await localFile('application/octet-stream', pdf('e1'), 'pdf'));
await keeps(e.id, undefined, await localFile('omitted', png(70, 60, 50), 'png'));
await becomes(e.id, 'application/pdf');
await keeps(e.id, 'application/octet-stream', await localFile('application/octet-stream', png(80, 90, 100), 'png'));
await keeps(e.id, 'binary/octet-stream', await localFile('binary/octet-stream', png(100, 90, 80), 'png'));
await keeps(e.id, undefined, await localFile('omitted', png(110, 120, 130), 'png'));

say('', '  summary of section 6: file | type before | mimeType given -> answer | later get_file_metadata | head revision');
for (const r of rows.slice(summarized.length)) say(`  ${r.title.padEnd(21)} | ${String(r.was).padEnd(26)} | ${r.given.padEnd(26)} -> ${r.answered} | ${r.read} | ${r.revision}`);

say('', '### Cleanup: permanently delete every blob and the folder, then read each back');
const children = await call(h, 'search_files', { query: `parentId = '${folderId}'` });
const childIds = (children.data?.files ?? []).map((f) => f.id).sort();
check('the folder holds exactly the blobs this pass made: no replacement made another file', same(childIds, made.filter((id) => id !== folderId).sort()), `${childIds.length} children`);
for (const id of made) {
  const deleted = await call(h, 'delete_file', { fileId: id });
  check(`delete_file ${id}`, deleted.ok);
}
for (const id of made) {
  const gone = await call(h, 'get_file_metadata', { fileId: id });
  check(`${id} is not found`, !gone.ok && /not found/i.test(gone.text));
}
const leftovers = await call(h, 'search_files', { query: "title contains 'issue-425'" });
check('no file titled issue-425 remains in the account', (leftovers.data?.files ?? []).length === 0, `${(leftovers.data?.files ?? []).length} found`);
const leftoversTrashed = await call(h, 'search_files', { query: "title contains 'issue-425' and trashed = true" });
check('and none in the trash', (leftoversTrashed.data?.files ?? []).length === 0, `${(leftoversTrashed.data?.files ?? []).length} found`);
await h.close();
await rm(workdir, { recursive: true, force: true });

say('', `## ${failures.length === 0 ? `verdict PASS: ${passed} checks, 0 failed` : `verdict FAIL: ${passed} checks passed, ${failures.length} failed`}`);
for (const failure of failures) say(`  failed: ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
