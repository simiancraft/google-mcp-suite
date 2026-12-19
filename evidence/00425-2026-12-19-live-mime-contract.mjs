// Live pass for the update_file_from_path MIME contract, over stdio MCP against the built server.
// Usage: node live-mime-contract.mjs <checkout built at the head> <checkout built at the commit before> <workdir>
// Every Drive fixture is made by this pass and permanently deleted by it; nothing else is written.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const [head, base, workdir] = process.argv.slice(2);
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
  const client = new Client({ name: 'issue-425-live-mime-contract', version: '0' });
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
say(`# update_file_from_path MIME contract, live pass, ${stamp}`);
say(`code under test (head):          ${rev(head)} (dist built from it; node ${process.version})`);
say(`the commit before, section 4 only: ${rev(base)} (dist built from it)`);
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
const b = madeB.data.id;
check('blob A is a text/plain blob in the folder', madeA.data?.mimeType === 'text/plain' && madeA.data?.parentId === folderId, madeA.data?.mimeType);
check('blob B is a text/plain blob in the folder', madeB.data?.mimeType === 'text/plain' && madeB.data?.parentId === folderId, madeB.data?.mimeType);
const described = await call(h, 'update_file', { fileId: a, description: 'issue 425 MIME contract pass; disposable' });
check('blob A is given a description with update_file (to watch it through the replacements)', described.ok && described.data?.description === 'issue 425 MIME contract pass; disposable');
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

say('', '### 2. The documented pair: a text/plain file replaced with mimeType "text/csv", then replaced with mimeType omitted');
let expectedRevisions = 1;
/** One replacement on blob A; checks everything but the resulting type, which the caller judges. */
async function replace(given) {
  const local = await localFile(given ?? 'omitted');
  const args = given === undefined ? { fileId: a, path: local.file } : { fileId: a, path: local.file, mimeType: given };
  const answer = await call(h, 'update_file_from_path', args);
  const meta = await call(h, 'get_file_metadata', { fileId: a });
  const revisions = await revisionsOf(h, a);
  expectedRevisions += 1;
  const headRevision = revisions.at(-1);
  const sound =
    answer.ok && answer.data?.id === a && meta.data?.id === a &&
    revisions.length === expectedRevisions && headRevision?.md5 === local.md5 && headRevision?.size === local.size &&
    ['title', 'parentId', 'description'].every((k) => answer.data?.[k] === metaA0.data?.[k] && meta.data?.[k] === metaA0.data?.[k]) &&
    !isWorkspace(answer.data?.mimeType) && !isWorkspace(meta.data?.mimeType);
  return { answer, meta, headRevision, sound, answered: answer.data?.mimeType, read: meta.data?.mimeType, revision: headRevision?.mimeType };
}
const SOUND = 'same ID, one more revision whose md5 and size are the local file\'s, same title, parent, and description, not a Workspace type';
const csv = await replace('text/csv');
check(`mimeType "text/csv" on the text/plain file: ${SOUND}`, csv.sound);
check('the file is text/csv afterwards: in the answer, in a later get_file_metadata, and on the new revision', csv.answered === 'text/csv' && csv.read === 'text/csv' && csv.revision === 'text/csv', `answer ${csv.answered}, read ${csv.read}, revision ${csv.revision}`);
const keptCsv = await replace(undefined);
check(`mimeType omitted: ${SOUND}`, keptCsv.sound);
check('the file keeps text/csv, the type it had', keptCsv.answered === 'text/csv' && keptCsv.read === 'text/csv' && keptCsv.revision === 'text/csv', `answer ${keptCsv.answered}, read ${keptCsv.read}, revision ${keptCsv.revision}`);

say('', '### 3. The general statement, "a given mimeType becomes the file\'s MIME type": other types, none matching the bytes sent');
say('  every file sent is a short line of CSV text; each row gives the type asked for and the type Drive reports afterwards');
const GIVEN = [
  'application/pdf',
  'image/png',
  'application/json',
  'text/html',
  'application/zip',
  'video/mp4',
  'application/x-issue-425-made-up',
  'application/vnd.google-earth.kml+xml',
  'application/octet-stream',
  'text/plain',
];
const table = [];
for (const given of GIVEN) {
  const result = await replace(given);
  check(`mimeType "${given}": ${SOUND}`, result.sound);
  check(`the file is ${given} afterwards (answer, later read, and revision)`, result.answered === given && result.read === given && result.revision === given, `answer ${result.answered}, read ${result.read}, revision ${result.revision}`);
  table.push([given, result.answered, result.read, result.revision]);
  if (given === 'application/pdf' || given === 'application/x-issue-425-made-up') {
    const kept = await replace(undefined);
    check(`then mimeType omitted: ${SOUND}`, kept.sound);
    check(`the file keeps ${given}`, kept.answered === given && kept.read === given && kept.revision === given, `answer ${kept.answered}, read ${kept.read}, revision ${kept.revision}`);
    table.push(['(omitted)', kept.answered, kept.read, kept.revision]);
  }
}
say('  a blob type in mixed case passes the schema and is sent as given; what Drive stores is recorded here, not promised anywhere:');
const mixed = await replace('Text/CSV');
check(`mimeType "Text/CSV": ${SOUND}`, mixed.sound);
check('the file is text/csv afterwards, in some letter case', String(mixed.answered).toLowerCase() === 'text/csv' && String(mixed.read).toLowerCase() === 'text/csv', `answer ${mixed.answered}, read ${mixed.read}, revision ${mixed.revision}`);
table.push(['Text/CSV', mixed.answered, mixed.read, mixed.revision]);
say('', '  mimeType given -> answer | later get_file_metadata | head revision');
for (const [given, answered, read, revision] of table) say(`  ${given.padEnd(38)} -> ${answered} | ${read} | ${revision}`);

say('', '### 3b. update_file does not take a MIME type');
const beforeMeta = await call(h, 'get_file_metadata', { fileId: a });
const viaUpdate = await call(h, 'update_file', { fileId: a, mimeType: 'text/plain' });
check('update_file refuses a mimeType key', !viaUpdate.ok && /Invalid arguments for update_file/.test(viaUpdate.text) && /mimeType/.test(viaUpdate.text));
const afterMeta = await call(h, 'get_file_metadata', { fileId: a });
check('blob A is unchanged by it', afterMeta.data?.mimeType === beforeMeta.data?.mimeType && afterMeta.data?.modifiedTime === beforeMeta.data?.modifiedTime, `${afterMeta.data?.mimeType}, ${afterMeta.data?.modifiedTime}`);

// ================= the commit before, on blob B only
say('', '### 4. What the gap did: the same mixed-case Workspace mimeType through the head and through the build of the commit before, on blob B');
const revB0 = await revisionsOf(h, b);
const metaB0 = await call(h, 'get_file_metadata', { fileId: b });
const probe = await localFile('gap');
const gapArgs = { fileId: b, path: probe.file, mimeType: 'Application/Vnd.Google-Apps.Document' };
const atHead = await call(h, 'update_file_from_path', gapArgs);
check('head: refused as an invalid argument', !atHead.ok && /must not be a Google Workspace type/.test(atHead.text));
const revB1 = await revisionsOf(h, b);
const metaB1 = await call(h, 'get_file_metadata', { fileId: b });
check('head: blob B has the same single revision, modifiedTime, and MIME type', same(revB1, revB0) && metaB1.data?.modifiedTime === metaB0.data?.modifiedTime && metaB1.data?.mimeType === 'text/plain', `${metaB1.data?.mimeType}, ${metaB1.data?.modifiedTime}`);
say('', `## Server P: dist/drive/index.js of the commit before (${rev(base).slice(0, 7)}) over stdio; this one call, and the reads after it`);
const p = await connect(base);
const atBase = await call(p, 'update_file_from_path', gapArgs);
check('the commit before: the same arguments pass its input schema and reach Drive', !/Invalid arguments/.test(atBase.text ?? ''), atBase.ok ? 'the call succeeded' : 'refused later, by the handler or by Drive');
const metaB2 = await call(p, 'get_file_metadata', { fileId: b });
const revB2 = await call(p, 'list_revisions', { fileId: b });
say(`  observed, the commit before: the call ${atBase.ok ? `succeeded and answered mimeType ${atBase.data?.mimeType}, fileSize ${atBase.data?.fileSize}` : `failed: ${atBase.text.replaceAll('\n', ' | ')}`}`);
say(`  observed, blob B afterwards: mimeType ${metaB2.data?.mimeType}, fileSize ${metaB2.data?.fileSize}, modifiedTime ${metaB2.data?.modifiedTime} (before: ${metaB0.data?.mimeType}, ${metaB0.data?.fileSize}, ${metaB0.data?.modifiedTime}); list_revisions ${revB2.ok ? `${(revB2.data?.revisions ?? []).length} revision(s)` : `failed: ${revB2.text}`}`);
await p.close();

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
