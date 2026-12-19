// Live pass for the MIME wording of update_file_from_path as it reads at the head, over stdio MCP
// against the built server. It supersedes live-mime-wording.mjs and live-type-detection-probe.mjs,
// whose expectations were written for the wording of 8595871 and failed on application/octet-stream
// files. Every statement the head serves or documents about the file's MIME type is put to Drive:
//   S1  a given type that differs replaces the file's type (on files of any type);
//   S2  mimeType omitted on a file of any type other than application/octet-stream keeps the type;
//   S3  application/octet-stream (or binary/octet-stream) given on a file of another type leaves the
//       type as it is, so a file cannot be set back to application/octet-stream;
//   S4  on an application/octet-stream file, with mimeType omitted or given as the generic type, the
//       file gets the type Drive detects from the new bytes when it recognizes them (the texts name
//       PNG, PDF, GIF, and HTML) and stays application/octet-stream when it does not (the texts name
//       an empty ZIP archive, JSON, CSV, plain text, and random bytes);
//   S5  the returned mimeType is the type the file has afterwards;
//   S6  a Google Workspace mimeType is refused in any letter case, and nothing is touched;
//   S7  nothing is converted to a Google Workspace type; the file keeps its ID, title, and parent,
//       and gains one revision holding the local bytes.
// This is the second version. The first (live-mime-wording-head-run1.mjs) also expected an
// application/octet-stream file given binary/octet-stream with plain text to stay
// application/octet-stream; no text at the head says so, and Drive made the file binary/octet-stream.
// That case, and two more like it, are recorded here as observations and judged against nothing.
// Usage: node live-mime-wording-head.mjs <checkout built at the head> <workdir>
// Every Drive fixture is made by this pass and permanently deleted by it; nothing else is written.
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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

const transport = new StdioClientTransport({
  command: 'node',
  args: [path.join(head, 'dist/drive/index.js')],
  env: { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_ACCOUNT: 'agents' },
  stderr: 'inherit',
});
const h = new Client({ name: 'issue-425-live-mime-wording-head', version: '0' });
await h.connect(transport);

const shown = (args) => JSON.stringify(args, (_key, value) => (typeof value === 'string' && value.length > 300 ? `<${value.length} characters>` : value));
async function call(name, args) {
  const started = Date.now();
  const at = new Date(started).toISOString().slice(11);
  let result;
  try {
    result = await h.callTool({ name, arguments: args }, undefined, { timeout: 300_000 });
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
async function revisionsOf(fileId) {
  const listed = await call('list_revisions', { fileId });
  return (listed.data?.revisions ?? []).map((r) => ({ id: r.id, md5: r.md5Checksum, size: r.size, mimeType: r.mimeType }));
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isWorkspace = (mimeType) => String(mimeType).toLowerCase().startsWith('application/vnd.google-apps');
const GENERIC = 'application/octet-stream';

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
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])),
    chunk('IDAT', zlib.deflateSync(Buffer.from([0, r, g, b]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const files = path.join(workdir, 'files');
await rm(workdir, { recursive: true, force: true });
await mkdir(files, { recursive: true });
const stamp = new Date().toISOString();
say(`# update_file_from_path: the MIME wording as it reads at the head, live pass, ${stamp}`);
say(`code under test (head): ${rev(head)} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every Drive fixture below is made and removed by this pass');
say('redacted: email addresses, the account holder display name, the profile photo link, permission IDs, and the My Drive root ID');

// Every call to a generator yields different bytes, so every revision is told apart by its checksum.
const nonce = () => randomBytes(4).toString('hex');
const KINDS = {
  'PNG image': () => png(randomBytes(1)[0], randomBytes(1)[0], randomBytes(1)[0]),
  'PDF document': () => Buffer.from(`%PDF-1.4\n% issue 425 ${nonce()} ${stamp}\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`),
  'GIF image': () => Buffer.from(`47494638396101000100800000${randomBytes(3).toString('hex')}ffffff21f90401000000002c00000000010001000002024401003b`, 'hex'),
  'HTML text': () => Buffer.from(`<!DOCTYPE html>\n<html><head><title>issue 425 ${nonce()}</title></head><body><p>${stamp}</p></body></html>\n`),
  'ZIP archive (empty)': () => Buffer.concat([Buffer.from('504b0506', 'hex'), Buffer.alloc(16), Buffer.from([8, 0]), randomBytes(8)]),
  'JSON text': () => Buffer.from(`{"issue":425,"pass":"${nonce()}","at":"${stamp}"}\n`),
  'CSV text': () => Buffer.from(`issue,pass,step\n425,wording,${nonce()} ${stamp}\n`),
  'plain text': () => Buffer.from(`issue 425 wording pass, plain text ${nonce()}, ${stamp}\n`),
  '1024 random bytes': () => randomBytes(1024),
};
/** What the head's texts say Drive detects, and what they say it does not. */
const DETECTED = { 'PNG image': 'image/png', 'PDF document': 'application/pdf', 'GIF image': 'image/gif', 'HTML text': 'text/html' };
const NOT_DETECTED = ['ZIP archive (empty)', 'JSON text', 'CSV text', 'plain text', '1024 random bytes'];

let serial = 0;
async function localFile(kind) {
  serial += 1;
  const file = path.join(files, `issue-425-${String(serial).padStart(2, '0')}.dat`);
  const bytes = KINDS[kind]();
  await writeFile(file, bytes);
  return { file, md5: md5Of(bytes), size: String(bytes.length), kind };
}

// ================= what the head serves and documents
say('', '## The texts under test');
const listed = await h.listTools();
const tool = listed.tools.find((t) => t.name === 'update_file_from_path');
const description = tool?.description ?? '';
const field = tool?.inputSchema.properties.mimeType.description ?? '';
say(`tools/list: ${listed.tools.length} tools`);
say(`served description: ${description}`);
say(`served mimeType field: ${field}`);
const readme = (await readFile(path.join(head, 'src/drive/README.md'), 'utf8')).replace(/\s+/g, ' ');
const coverage = (await readFile(path.join(head, 'src/drive/COVERAGE.md'), 'utf8')).replace(/\s+/g, ' ');
const capabilities = await readFile(path.join(head, 'src/drive/CAPABILITIES.md'), 'utf8');
check('the served description states the contract this pass tests',
  description.includes("A given mimeType is sent as the content type of the new data, and Drive sets the file's MIME type from it: a different type such as text/csv replaces the file's type.") &&
  description.includes('With mimeType omitted, or given as application/octet-stream, a file of any other type keeps the type it has now, while a file whose type is application/octet-stream gets the type Drive detects from the new bytes when it recognizes them (seen for PNG, PDF, GIF, and HTML content) and stays application/octet-stream when it does not.') &&
  description.includes('The returned mimeType is the type the file has afterwards.') &&
  description.includes('Google Workspace files are refused, and nothing is converted.'));
check('the served mimeType field states it too',
  field.includes("When given, Drive sets the file's MIME type from it: a different type such as text/csv replaces the current one.") &&
  field.includes('When omitted, or given as application/octet-stream, a file of any other type keeps its type, while a file whose type is application/octet-stream gets the type Drive detects from the new bytes when it recognizes them (seen for PNG, PDF, GIF, and HTML content) and stays application/octet-stream when it does not.') &&
  field.includes('The mimeType in the result is the type the file has afterwards.'));
check('README.md states it: other types keep their type; the generic type is the exception both ways',
  readme.includes('Omit `mimeType` and a file of any type other than `application/octet-stream` keeps the type it has now.') &&
  readme.includes('Given `application/octet-stream` (or `binary/octet-stream`) on a file of another type, Drive replaces the content and leaves the file\'s type as it is, so this method cannot set a file of another type back to `application/octet-stream`.') &&
  readme.includes('On a file whose type is `application/octet-stream`, with `mimeType` omitted or given as the generic type, Drive sets a type it detects from the new bytes when it recognizes them: in the calls tried, PNG, PDF, GIF, and HTML content changed the file\'s type, while an empty ZIP archive, JSON, CSV, plain text, and random bytes left it `application/octet-stream`.'));
check('COVERAGE.md states it',
  coverage.includes('so a file of any type other than `application/octet-stream` keeps its type') &&
  coverage.includes('A file whose type is `application/octet-stream` does not reliably keep it.') &&
  coverage.includes('So this method cannot set a file of another type back to `application/octet-stream`.'));
check('CAPABILITIES.md carries the served description word for word', capabilities.includes(description));
const stale = [
  "becomes the file's MIME type",
  'Omit mimeType to keep the MIME type the file has now',
  'application/octet-stream leaves the type as it is',
  'When omitted, the file keeps the MIME type it has now',
  'application/octet-stream does not, and the file keeps its type',
];
check('none of the statements the two earlier passes disproved is served', stale.every((s) => !(description + field).includes(s)));

// One replacement. It checks what every replacement owes whatever the type does (S5 and S7): the
// same ID, one more revision holding the local bytes, title and parent kept, nothing converted, and
// the answer's mimeType equal to the type read back afterwards. The caller judges the type.
const expectedRevisions = {};
const watched = {};
const rows = [];
async function replace(fileId, given, kind) {
  const sent = await localFile(kind);
  const before = await call('get_file_metadata', { fileId });
  const args = given === undefined ? { fileId, path: sent.file } : { fileId, path: sent.file, mimeType: given };
  const answer = await call('update_file_from_path', args);
  const meta = await call('get_file_metadata', { fileId });
  const revisions = await revisionsOf(fileId);
  expectedRevisions[fileId] += 1;
  const headRevision = revisions.at(-1);
  const label = `${before.data?.title} (${before.data?.mimeType}), ${kind}, mimeType ${given === undefined ? 'omitted' : `"${given}"`}`;
  check(`${label}: same ID, one more revision whose md5 and size are the local file's, same title and parent, not a Workspace type`,
    answer.ok && answer.data?.id === fileId && meta.data?.id === fileId &&
    revisions.length === expectedRevisions[fileId] && headRevision?.md5 === sent.md5 && headRevision?.size === sent.size &&
    ['title', 'parentId'].every((k) => answer.data?.[k] === watched[fileId]?.[k] && meta.data?.[k] === watched[fileId]?.[k]) &&
    !isWorkspace(answer.data?.mimeType) && !isWorkspace(meta.data?.mimeType),
    `${revisions.length} revisions`);
  check(`${label}: the returned mimeType is the type the file has afterwards (answer, later get_file_metadata, and head revision agree)`,
    typeof answer.data?.mimeType === 'string' && answer.data.mimeType === meta.data?.mimeType && answer.data.mimeType === headRevision?.mimeType,
    `answer ${answer.data?.mimeType}, read ${meta.data?.mimeType}, revision ${headRevision?.mimeType}`);
  const row = { title: before.data?.title, was: before.data?.mimeType, kind, given: given ?? '(omitted)', answered: answer.data?.mimeType, read: meta.data?.mimeType, revision: headRevision?.mimeType };
  rows.push(row);
  return row;
}
/** S1: a given type that differs replaces the file's type. */
async function becomes(fileId, given, kind = 'CSV text') {
  const row = await replace(fileId, given, kind);
  check(`S1  ${row.title}: given "${given}" on a ${row.was} file with ${kind} bytes, the file is ${given} afterwards`, row.was !== given && row.read === given, `was ${row.was}, afterwards ${row.read}`);
  return row;
}
/** S2 and S3: omitted, or a generic type, on a file of another type: the file keeps its type. */
async function keeps(fileId, given, kind = 'CSV text') {
  const row = await replace(fileId, given, kind);
  check(`${given === undefined ? 'S2' : 'S3'}  ${row.title}: ${given === undefined ? 'mimeType omitted' : `given "${given}"`} on a ${row.was} file with ${kind} bytes, the file keeps ${row.was}`, row.was !== GENERIC && row.read === row.was, `was ${row.was}, afterwards ${row.read}`);
  return row;
}

const made = [];
async function fixture(title, contentMimeType, bytes, parentId) {
  const created = await call('create_file', { title, contentMimeType, base64Content: bytes.toString('base64'), parentId, disableConversionToGoogleType: true });
  const id = created.data.id;
  made.push(id);
  expectedRevisions[id] = 1;
  watched[id] = created.data;
  return { id, type: created.data?.mimeType, md5: md5Of(bytes) };
}

say('', '### Antecedents: a disposable folder and a text/plain blob A, made here');
const folder = await call('create_file', { title: `issue-425-wording-${stamp}`, contentMimeType: 'application/vnd.google-apps.folder' });
const folderId = folder.data.id;
const a = await fixture('issue-425-wording-a.txt', 'text/plain', Buffer.from(`issue 425 wording pass, blob A, ${stamp}\n`), folderId);
check('blob A is a text/plain blob', a.type === 'text/plain', a.type);
const revA0 = await revisionsOf(a.id);
const metaA0 = await call('get_file_metadata', { fileId: a.id });

say('', '### 1. S6: a Google Workspace mimeType is refused in any letter case, and the blob is not touched');
const refusedFile = await localFile('CSV text');
for (const mimeType of ['application/vnd.google-apps.document', 'Application/Vnd.Google-Apps.Document', 'APPLICATION/VND.GOOGLE-APPS.SPREADSHEET', 'application/vnd.Google-apps.folder', 'application/VND.google-apps.presentation']) {
  const refused = await call('update_file_from_path', { fileId: a.id, path: refusedFile.file, mimeType });
  check(`S6  ${mimeType} is refused as an invalid argument`, !refused.ok && /Invalid arguments for update_file_from_path/.test(refused.text) && /must not be a Google Workspace type/.test(refused.text));
}
const revA1 = await revisionsOf(a.id);
const metaA1 = await call('get_file_metadata', { fileId: a.id });
check('S6  after the five refusals blob A has the same single revision', same(revA1, revA0) && revA1.length === 1, `${revA1.length} revision(s)`);
check('S6  and the same modifiedTime, size, MIME type, title, and parent', ['modifiedTime', 'fileSize', 'mimeType', 'title', 'parentId'].every((k) => metaA1.data?.[k] === metaA0.data?.[k]), `${metaA1.data?.modifiedTime}, ${metaA1.data?.mimeType}`);

say('', '### 2. Blob A, a file of another type: S1, S2, and S3 in turn, with bytes that match no given type and bytes that say what they are');
await keeps(a.id, GENERIC); // from text/plain, CSV bytes
await keeps(a.id, GENERIC, 'PNG image'); // from text/plain, PNG bytes
await keeps(a.id, undefined, 'PNG image'); // from text/plain, PNG bytes
await keeps(a.id, undefined, 'PDF document');
await becomes(a.id, 'text/csv');
await keeps(a.id, undefined);
await keeps(a.id, GENERIC); // from text/csv
await keeps(a.id, 'binary/octet-stream', 'PNG image'); // from text/csv
await becomes(a.id, 'application/pdf');
await keeps(a.id, undefined, 'HTML text');
await keeps(a.id, GENERIC, 'PNG image'); // from application/pdf
await becomes(a.id, 'image/png', 'PDF document');
await keeps(a.id, GENERIC, 'PDF document'); // from image/png
await keeps(a.id, 'binary/octet-stream'); // from image/png
await keeps(a.id, undefined, 'GIF image');
await becomes(a.id, 'application/json');
await becomes(a.id, 'text/html');
await becomes(a.id, 'application/zip');
await becomes(a.id, 'video/mp4');
await becomes(a.id, 'application/x-issue-425-made-up');
await keeps(a.id, undefined, '1024 random bytes');
await becomes(a.id, 'application/vnd.google-earth.kml+xml');
await keeps(a.id, GENERIC); // from kml
await becomes(a.id, 'text/plain', 'PNG image');

say('', '### 3. S4: fresh application/octet-stream blobs titled .bin, each replaced once');
const s4rows = [];
let blob = 0;
async function trial(kind, given, judged = true) {
  blob += 1;
  const title = `issue-425-wording-${String(blob).padStart(2, '0')}.bin`;
  say('', `--- ${title}: ${kind}, mimeType ${given === undefined ? 'omitted' : `"${given}"`}`);
  const made1 = await fixture(title, GENERIC, Buffer.from(`issue 425 wording pass, original content of ${title}, ${stamp}\n`), folderId);
  check(`${title}: the fixture is an application/octet-stream file`, made1.type === GENERIC, made1.type);
  const row = await replace(made1.id, given, kind);
  row.id = made1.id;
  s4rows.push(row);
  if (!judged) {
    row.unjudged = true;
    say(`  observed, and promised by no text at the head: an application/octet-stream file given "${given}" with ${kind} bytes is ${row.read} afterwards`);
    return row;
  }
  if (kind in DETECTED) {
    check(`S4  ${title}: ${given === undefined ? 'mimeType omitted' : `given "${given}"`}, ${kind} bytes: the file gets the type Drive detects (${DETECTED[kind]})`, row.read === DETECTED[kind], `afterwards ${row.read}`);
  } else {
    check(`S4  ${title}: ${given === undefined ? 'mimeType omitted' : `given "${given}"`}, ${kind} bytes: the file stays application/octet-stream`, row.read === GENERIC, `afterwards ${row.read}`);
  }
  return row;
}
say('  3a. mimeType omitted, one fresh blob per kind of content the texts name');
for (const kind of [...Object.keys(DETECTED), ...NOT_DETECTED]) await trial(kind, undefined);
say('', '  3b. application/octet-stream given outright');
for (const kind of ['PNG image', 'PDF document', 'GIF image', 'HTML text', 'plain text', 'CSV text']) await trial(kind, GENERIC);
say('', '  3c. binary/octet-stream given (README.md names it beside the generic type)');
await trial('PNG image', 'binary/octet-stream');
say('', '  3d. binary/octet-stream given with bytes Drive does not recognize: no text at the head speaks to this; recorded only');
const unpromised = [];
for (const kind of ['plain text', 'CSV text', '1024 random bytes']) unpromised.push(await trial(kind, 'binary/octet-stream', false));

say('', '### 4. S1 on an application/octet-stream file: a given type that differs replaces it, whatever the bytes say; then S3: it cannot be set back');
const b = await fixture('issue-425-wording-b.bin', GENERIC, Buffer.from(`issue 425 wording pass, blob B, ${stamp}\n`), folderId);
check('blob B is application/octet-stream', b.type === GENERIC, b.type);
await becomes(b.id, 'text/csv', 'PNG image'); // the bytes are a PNG; the given type is the one the texts say wins
const back = await keeps(b.id, GENERIC, 'plain text');
check('S3  so a file of another type is not set back to application/octet-stream by this method', back.was === 'text/csv' && back.read === 'text/csv', `afterwards ${back.read}`);
await keeps(b.id, undefined, 'PNG image');

say('', '### 5. COVERAGE.md: the title did not decide the type on a replacement');
const c = await fixture('issue-425-wording-c.bin', GENERIC, Buffer.from(`issue 425 wording pass, blob C, ${stamp}\n`), folderId);
check('blob C is application/octet-stream', c.type === GENERIC, c.type);
const renamed = await call('update_file', { fileId: c.id, name: 'issue-425-wording-c.csv' });
watched[c.id] = renamed.data;
check('update_file renamed it .csv and it is still application/octet-stream', renamed.ok && renamed.data?.title === 'issue-425-wording-c.csv' && renamed.data?.mimeType === GENERIC, renamed.data?.mimeType);
const titled = await replace(c.id, undefined, 'CSV text');
check('renamed .csv and given CSV bytes with mimeType omitted, the file stays application/octet-stream', titled.read === GENERIC, `afterwards ${titled.read}`);

say('', '### Summary: file | type before | new content | mimeType given -> answer | later get_file_metadata | head revision');
for (const r of rows) say(`  ${String(r.title).padEnd(26)} | ${String(r.was).padEnd(36)} | ${r.kind.padEnd(19)} | ${r.given.padEnd(36)} -> ${r.answered} | ${r.read} | ${r.revision}`);
const other = rows.filter((r) => r.was !== GENERIC);
const s1 = rows.filter((r) => !['(omitted)', GENERIC, 'binary/octet-stream'].includes(r.given));
const s2 = other.filter((r) => r.given === '(omitted)');
const s3 = other.filter((r) => r.given === GENERIC);
const s3b = other.filter((r) => r.given === 'binary/octet-stream');
const s4 = rows.filter((r) => !r.unjudged && r.was === GENERIC && ['(omitted)', GENERIC, 'binary/octet-stream'].includes(r.given));
const s4det = s4.filter((r) => r.kind in DETECTED);
const s4not = s4.filter((r) => !(r.kind in DETECTED));
say(`  S1  a given type that differs: ${s1.length} calls, ${new Set(s1.map((r) => r.given)).size} distinct types; it became the file's type in ${s1.filter((r) => r.read === r.given).length} of ${s1.length}`);
say(`  S2  mimeType omitted on a file of another type: the file kept its type in ${s2.filter((r) => r.read === r.was).length} of ${s2.length} (from ${[...new Set(s2.map((r) => r.was))].join(', ')})`);
say(`  S3  application/octet-stream given on a file of another type: the file kept its type in ${s3.filter((r) => r.read === r.was).length} of ${s3.length} (from ${[...new Set(s3.map((r) => r.was))].join(', ')}); binary/octet-stream: ${s3b.filter((r) => r.read === r.was).length} of ${s3b.length}`);
say(`  S4  on an application/octet-stream file, omitted or generic, bytes the texts say Drive recognizes: the type changed to the detected one in ${s4det.filter((r) => r.read === DETECTED[r.kind]).length} of ${s4det.length}`);
say(`  S4  on an application/octet-stream file, omitted or generic, bytes the texts say it does not: the file stayed application/octet-stream in ${s4not.filter((r) => r.read === GENERIC).length} of ${s4not.length}`);
say(`  not promised by any text: binary/octet-stream given on an application/octet-stream file with bytes Drive does not recognize: ${unpromised.map((r) => `${r.kind} -> ${r.read}`).join('; ')}`);
say(`  S5  the answer, a later get_file_metadata, and the head revision agreed on the type in ${rows.filter((r) => r.answered === r.read && r.read === r.revision).length} of ${rows.length} replacements`);

say('', '### Cleanup: permanently delete every blob and the folder, then read each back');
const children = await call('search_files', { query: `parentId = '${folderId}'` });
const childIds = (children.data?.files ?? []).map((f) => f.id).sort();
check('the folder holds exactly the blobs this pass made: no replacement made another file', same(childIds, [...made].sort()), `${childIds.length} children`);
for (const id of [...made, folderId]) {
  const deleted = await call('delete_file', { fileId: id });
  check(`delete_file ${id}`, deleted.ok);
}
for (const id of [...made, folderId]) {
  const gone = await call('get_file_metadata', { fileId: id });
  check(`${id} is not found`, !gone.ok && /not found/i.test(gone.text));
}
const leftovers = await call('search_files', { query: "title contains 'issue-425'" });
check('no file titled issue-425 remains in the account', (leftovers.data?.files ?? []).length === 0, `${(leftovers.data?.files ?? []).length} found`);
const leftoversTrashed = await call('search_files', { query: "title contains 'issue-425' and trashed = true" });
check('and none in the trash', (leftoversTrashed.data?.files ?? []).length === 0, `${(leftoversTrashed.data?.files ?? []).length} found`);
await h.close();
await rm(workdir, { recursive: true, force: true });

say('', `## ${failures.length === 0 ? `verdict PASS: ${passed} checks, 0 failed` : `verdict FAIL: ${passed} checks passed, ${failures.length} failed`}`);
for (const failure of failures) say(`  failed: ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
