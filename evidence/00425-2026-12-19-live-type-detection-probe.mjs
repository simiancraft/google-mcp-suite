// Live probe: what decides the MIME type of an application/octet-stream file after
// update_file_from_path, over stdio MCP against the built server. It follows the one failed check of
// live-mime-wording.mjs ("mimeType omitted on an application/octet-stream file, the file keeps
// application/octet-stream": the file became image/png when the new bytes were a PNG).
// For each kind of content, a fresh application/octet-stream blob is made and replaced once, with
// mimeType omitted (the handler then sends the file's current type, application/octet-stream) or
// with application/octet-stream given; the type Drive reports afterwards is recorded.
// Usage: node live-type-detection-probe.mjs <checkout built at the head> <workdir>
// Every Drive fixture is made by this pass and permanently deleted by it; nothing else is written.
import { createHash, randomBytes } from 'node:crypto';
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

const transport = new StdioClientTransport({
  command: 'node',
  args: [path.join(head, 'dist/drive/index.js')],
  env: { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_ACCOUNT: 'agents' },
  stderr: 'inherit',
});
const h = new Client({ name: 'issue-425-live-type-detection-probe', version: '0' });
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
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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
say(`# update_file_from_path on application/octet-stream files: what decides the type afterwards, live probe, ${stamp}`);
say(`code under test (head): ${rev(head)} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every Drive fixture below is made and removed by this pass');
say('redacted: email addresses, the account holder display name, the profile photo link, permission IDs, and the My Drive root ID');

const KINDS = {
  'PNG image': () => png(randomBytes(1)[0], randomBytes(1)[0], randomBytes(1)[0]),
  'PDF document': () => Buffer.from(`%PDF-1.4\n% issue 425 ${randomBytes(4).toString('hex')} ${stamp}\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`),
  'GIF image': () => Buffer.from('47494638396101000100800000' + randomBytes(3).toString('hex') + 'ffffff21f90401000000002c00000000010001000002024401003b', 'hex'),
  'ZIP archive (empty)': () => Buffer.concat([Buffer.from('504b0506', 'hex'), Buffer.alloc(16), Buffer.from([8, 0]), randomBytes(8)]),
  'HTML text': () => Buffer.from(`<!DOCTYPE html>\n<html><head><title>issue 425 ${randomBytes(4).toString('hex')}</title></head><body><p>${stamp}</p></body></html>\n`),
  'JSON text': () => Buffer.from(`{"issue":425,"pass":"${randomBytes(4).toString('hex')}","at":"${stamp}"}\n`),
  'CSV text': () => Buffer.from(`issue,pass,step\n425,probe,${randomBytes(4).toString('hex')} ${stamp}\n`),
  'plain text': () => Buffer.from(`issue 425 probe, plain text ${randomBytes(4).toString('hex')}, ${stamp}\n`),
  '1024 random bytes': () => randomBytes(1024),
};

say('', '### Antecedent: a disposable folder, made here');
const folder = await call('create_file', { title: `issue-425-detect-${stamp}`, contentMimeType: 'application/vnd.google-apps.folder' });
const folderId = folder.data.id;
const made = [];
let serial = 0;

/** A fresh application/octet-stream blob titled .bin holding plain text, replaced once. */
async function trial(kind, given) {
  serial += 1;
  const title = `issue-425-detect-${String(serial).padStart(2, '0')}.bin`;
  say('', `--- ${title}: ${kind}, mimeType ${given === undefined ? 'omitted' : `"${given}"`}`);
  const original = Buffer.from(`issue 425 probe, original content of ${title}, ${stamp}\n`);
  const created = await call('create_file', { title, contentMimeType: 'application/octet-stream', base64Content: original.toString('base64'), parentId: folderId, disableConversionToGoogleType: true });
  const id = created.data.id;
  made.push(id);
  check(`${title}: the fixture is an application/octet-stream file`, created.data?.mimeType === 'application/octet-stream', created.data?.mimeType);
  const bytes = KINDS[kind]();
  const local = path.join(files, `issue-425-${String(serial).padStart(2, '0')}.dat`);
  await writeFile(local, bytes);
  const args = given === undefined ? { fileId: id, path: local } : { fileId: id, path: local, mimeType: given };
  const answer = await call('update_file_from_path', args);
  const meta = await call('get_file_metadata', { fileId: id });
  const listed = await call('list_revisions', { fileId: id });
  const revisions = listed.data?.revisions ?? [];
  const headRevision = revisions.at(-1);
  check(`${title}: same ID, same title, two revisions, and the new one holds the local bytes`,
    answer.ok && answer.data?.id === id && meta.data?.title === title && revisions.length === 2 &&
    revisions[0].md5Checksum === md5Of(original) && headRevision?.md5Checksum === md5Of(bytes) && headRevision?.size === String(bytes.length));
  check(`${title}: the returned mimeType is the type the file has afterwards (answer, later get_file_metadata, and head revision agree)`,
    typeof answer.data?.mimeType === 'string' && answer.data.mimeType === meta.data?.mimeType && answer.data.mimeType === headRevision?.mimeType,
    `answer ${answer.data?.mimeType}, read ${meta.data?.mimeType}, revision ${headRevision?.mimeType}`);
  const row = { title, kind, given: given ?? '(omitted)', was: created.data?.mimeType, read: meta.data?.mimeType };
  say(`  observed: the file was ${row.was}; new content: ${kind}; mimeType ${row.given}; afterwards ${row.read}  => ${row.read === row.was ? 'the file kept its type' : 'THE TYPE CHANGED'}`);
  return row;
}

const rows = [];
say('', '## 1. mimeType omitted, one fresh application/octet-stream blob per kind of content');
for (const kind of Object.keys(KINDS)) rows.push(await trial(kind, undefined));
say('', '## 2. The PNG case again, twice more, to see whether it repeats');
rows.push(await trial('PNG image', undefined));
rows.push(await trial('PNG image', undefined));
say('', '## 3. application/octet-stream and binary/octet-stream given outright, on fresh application/octet-stream blobs');
for (const kind of ['PNG image', 'PDF document', 'plain text']) rows.push(await trial(kind, 'application/octet-stream'));
rows.push(await trial('PNG image', 'binary/octet-stream'));

say('', '## Summary: file | new content | mimeType given | type before -> type afterwards');
for (const r of rows) say(`  ${r.title} | ${r.kind.padEnd(20)} | ${r.given.padEnd(24)} | ${r.was} -> ${r.read}`);
const omitted = rows.filter((r) => r.given === '(omitted)');
const givenRows = rows.filter((r) => r.given !== '(omitted)');
const changed = (list) => list.filter((r) => r.read !== r.was);
say(`  mimeType omitted on an application/octet-stream file: ${omitted.length} calls; the file kept its type in ${omitted.length - changed(omitted).length}, and the type changed in ${changed(omitted).length} (${changed(omitted).map((r) => `${r.kind} -> ${r.read}`).join('; ') || 'none'})`);
say(`  an octet-stream type given on an application/octet-stream file: ${givenRows.length} calls; the file kept its type in ${givenRows.length - changed(givenRows).length}, and the type changed in ${changed(givenRows).length} (${changed(givenRows).map((r) => `${r.kind}, ${r.given} -> ${r.read}`).join('; ') || 'none'})`);
check('the served statement "Omit mimeType to keep the MIME type the file has now" holds on an application/octet-stream file, whatever the new bytes', changed(omitted).length === 0, `${omitted.length - changed(omitted).length} of ${omitted.length} kept the type`);
check('the served statement "application/octet-stream leaves the type as it is" holds on an application/octet-stream file, whatever the new bytes', changed(givenRows.filter((r) => r.given === 'application/octet-stream')).length === 0, `${givenRows.filter((r) => r.given === 'application/octet-stream' && r.read === r.was).length} of ${givenRows.filter((r) => r.given === 'application/octet-stream').length} kept the type`);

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
