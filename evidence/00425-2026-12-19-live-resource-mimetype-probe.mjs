// Live exploration, not a test of the head: what Drive does when the upload session's file resource
// names a mimeType. The head's handler sends an empty file resource ({}) and states the type only as
// X-Upload-Content-Type; live-type-detection-probe.mjs shows Drive then detects a type from the bytes
// of an application/octet-stream file. This asks whether a mimeType in the resource would pin it.
// The head's compiled transfer (dist/drive/lib/upload.js, resumableUpload) is called directly with a
// file resource the handler never sends; the handler itself is not run here.
// Usage: node live-resource-mimetype-probe.mjs <checkout built at the head> <workdir>
// Every Drive fixture is made by this pass and permanently deleted by it; nothing else is written.
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';

const [head, workdir] = process.argv.slice(2);
const dist = (p) => path.join(head, 'dist', p);
const { drive: makeDrive } = await import(path.join(head, 'node_modules/@googleapis/drive/build/index.js'));
const { authorizedClient } = await import(dist('auth/oauth.js'));
const { FILES_UPLOAD_URL, resumableUpload } = await import(dist('drive/lib/upload.js'));

const redact = (text) =>
  String(text)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/(upload_id|session_crd)=[^&\s"']+/g, '$1=<redacted>')
    .replaceAll(os.homedir(), '~');
const say = (...lines) => console.log(redact(lines.join('\n')));
const md5Of = (bytes) => createHash('md5').update(bytes).digest('hex');
const failures = [];
let passed = 0;
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (ok) passed += 1;
  else failures.push(label);
};

function png() {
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
    chunk('IDAT', zlib.deflateSync(Buffer.from([0, ...randomBytes(3)]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const auth = await authorizedClient('agents');
const drive = makeDrive({ version: 'v3', auth });
const files = path.join(workdir, 'files');
await rm(workdir, { recursive: true, force: true });
await mkdir(files, { recursive: true });
const stamp = new Date().toISOString();
say(`# A mimeType in the upload session's file resource: what Drive does with it, live exploration, ${stamp}`);
say(`transfer code: dist/drive/lib/upload.js of ${execFileSync('git', ['-C', head, 'rev-parse', 'HEAD']).toString().trim()} (node ${process.version}), called directly`);
say('the head\'s handler sends the file resource {} in every case; rows marked "as the handler sends" reproduce it, the others are requests the head never makes');
say('account: the dedicated agent test account (label "agents"); every Drive fixture below is made and removed by this pass');

const folder = (await drive.files.create({ requestBody: { name: `issue-425-resource-${stamp}`, mimeType: 'application/vnd.google-apps.folder' }, fields: 'id' })).data.id;
say('', `folder ${folder}`);
const made = [];
let serial = 0;
const rows = [];

/** A fresh blob of the given type holding plain text, then one resumable PATCH with the given resource and header. */
async function trial(label, fixtureType, resource, header, bytes) {
  serial += 1;
  const name = `issue-425-resource-${String(serial).padStart(2, '0')}.bin`;
  const original = Buffer.from(`issue 425 exploration, original content of ${name}, ${stamp}\n`);
  const created = (await drive.files.create({
    requestBody: { name, parents: [folder], mimeType: fixtureType },
    media: { mimeType: fixtureType, body: Readable.from(original) },
    fields: 'id,mimeType',
  })).data;
  made.push(created.id);
  check(`${name}: the fixture is a ${fixtureType} file`, created.mimeType === fixtureType, created.mimeType);
  const local = path.join(files, `issue-425-${String(serial).padStart(2, '0')}.dat`);
  await writeFile(local, bytes);
  say(`> ${name} (${created.mimeType}): PATCH ${FILES_UPLOAD_URL}/${created.id}?uploadType=resumable, file resource ${JSON.stringify(resource)}, X-Upload-Content-Type ${header ?? '(not sent)'}, ${label}`);
  let answered;
  let error;
  try {
    answered = await resumableUpload(drive, {
      method: 'PATCH',
      url: `${FILES_UPLOAD_URL}/${encodeURIComponent(created.id)}`,
      params: { fields: 'id,name,mimeType,md5Checksum', supportsAllDrives: true },
      metadata: resource,
      path: local,
      mimeType: header,
    });
  } catch (caught) {
    error = caught;
  }
  const after = (await drive.files.get({ fileId: created.id, fields: 'id,name,mimeType,md5Checksum' })).data;
  const replaced = after.md5Checksum === md5Of(bytes);
  say(`< ${error ? `FAILED: ${error.message}` : `answer ${JSON.stringify(answered)}`}`);
  say(`  observed: was ${created.mimeType}; afterwards ${after.mimeType}; content ${replaced ? 'replaced' : 'NOT replaced'}; name ${after.name === name ? 'kept' : `now ${after.name}`}`);
  rows.push({ name, label, was: created.mimeType, resource: JSON.stringify(resource), header: header ?? '(not sent)', after: after.mimeType, replaced, failed: error?.message });
  return { after, replaced, error };
}

const text = () => Buffer.from(`issue 425 exploration, plain text ${randomBytes(4).toString('hex')}, ${stamp}\n`);
const OCTET = 'application/octet-stream';
say('', '## 1. As the handler sends it: an empty resource, the type in the header only');
await trial('PNG bytes; as the handler sends with mimeType omitted', OCTET, {}, OCTET, png());
say('', '## 2. An application/octet-stream file, PNG bytes, with application/octet-stream named in the resource');
await trial('PNG bytes; resource and header both name it', OCTET, { mimeType: OCTET }, OCTET, png());
await trial('PNG bytes; resource names it, no header', OCTET, { mimeType: OCTET }, undefined, png());
say('', '## 3. A file of another type: can the resource set it back to application/octet-stream?');
await trial('plain text; as the handler sends with application/octet-stream given', 'text/csv', {}, OCTET, text());
await trial('plain text; resource and header both name application/octet-stream', 'text/csv', { mimeType: OCTET }, OCTET, text());
await trial('PNG bytes; resource and header both name application/octet-stream', 'text/csv', { mimeType: OCTET }, OCTET, png());
say('', '## 4. When the resource and the header disagree');
await trial('plain text; resource says application/pdf, header says text/plain', 'text/plain', { mimeType: 'application/pdf' }, 'text/plain', text());

say('', '## Summary: file | type before | file resource | X-Upload-Content-Type | bytes -> type afterwards');
for (const r of rows) say(`  ${r.name} | ${r.was.padEnd(24)} | ${r.resource.padEnd(41)} | ${r.header.padEnd(24)} | ${r.label.split(';')[0].padEnd(10)} -> ${r.failed ? `FAILED: ${r.failed}` : r.after}`);

say('', '### Cleanup: permanently delete every blob and the folder, then read each back');
const children = (await drive.files.list({ q: `'${folder}' in parents`, fields: 'files(id)' })).data.files.map((f) => f.id).sort();
check('the folder holds exactly the blobs this pass made', JSON.stringify(children) === JSON.stringify([...made].sort()), `${children.length} children`);
for (const id of [...made, folder]) {
  const status = (await drive.files.delete({ fileId: id })).status;
  check(`files.delete ${id}`, status === 204, `HTTP ${status}`);
}
for (const id of [...made, folder]) {
  const status = await drive.files.get({ fileId: id, fields: 'id' }).then((r) => r.status, (e) => e.status ?? e.code);
  check(`${id} is not found`, Number(status) === 404, `HTTP ${status}`);
}
const leftovers = (await drive.files.list({ q: "name contains 'issue-425'", fields: 'files(id,name,trashed)' })).data.files;
check('no file named issue-425 remains in the account, in or out of the trash', leftovers.length === 0, `${leftovers.length} found`);
await rm(workdir, { recursive: true, force: true });
say('', `## ${failures.length === 0 ? `done: ${passed} fixture and cleanup checks, 0 failed; the rows above are observations, not assertions` : `FAIL: ${failures.length} fixture or cleanup check(s) failed`}`);
for (const failure of failures) say(`  failed: ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
