// Live pass for export_file over stdio MCP, against the built server.
// Usage: node live-mcp-pass.mjs <checkout with dist built and dependencies installed> <scratch dir>
// Needs a test account authorized under the label "agents", plus pdftotext, unzip, and file on PATH.
// Every Drive fixture is made by this pass and removed by it; every local file lives in <workdir>.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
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
const md5 = (bytes) => createHash('md5').update(bytes).digest('hex');
const clip = (text, max = 600) => (text.length > max ? `${text.slice(0, max)}... [${text.length} chars]` : text);

const failures = [];
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};
const exists = (p) => lstat(p).then(() => true, () => false);
/** Every entry under `dir`, relative, sorted; directories end in '/'. */
async function tree(dir, prefix = '') {
  const out = [];
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = path.join(prefix, entry.name);
    if (entry.isDirectory()) out.push(`${rel}/`, ...(await tree(path.join(dir, entry.name), rel)));
    else out.push(rel);
  }
  return out;
}
const partFiles = async (dir) => (await tree(dir)).filter((name) => name.includes('.part'));

async function connect(label, extraEnv) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_ACCOUNT: 'agents', ...extraEnv };
  const transport = new StdioClientTransport({
    command: 'node',
    args: [path.join(worktree, 'dist/drive/index.js')],
    env,
    stderr: 'inherit',
    // The SDK's stdio client closes the server past 10 MiB of unread answer by default; the
    // comparison export through download_file_content (base64, inline) is larger than that.
    maxBufferSize: 64 * 1024 * 1024,
  });
  const client = new Client({ name: `issue-423-live-pass-${label}`, version: '0' });
  await client.connect(transport);
  return client;
}

/** Call a tool and print the request and the answer; returns { ok, data, text, ms, raw }. */
async function call(client, name, args, { quiet = false } = {}) {
  const started = Date.now();
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 900_000 });
  const ms = Date.now() - started;
  const text = (result.content ?? []).map((c) => c.text ?? '').join('\n');
  const ok = result.isError !== true;
  const shownArgs = Object.fromEntries(
    Object.entries(args).map(([k, v]) => [k, typeof v === 'string' && v.length > 300 ? `<${v.length} chars>` : v]),
  );
  if (!quiet) {
    say(`> ${name} ${JSON.stringify(shownArgs)}`, `< ${ok ? 'ok' : 'isError'} in ${ms} ms: ${clip(ok ? JSON.stringify(result.structuredContent) : text)}`);
  } else {
    say(`> ${name} ${JSON.stringify(shownArgs)}`, `< ${ok ? 'ok' : 'isError'} in ${ms} ms${ok ? '' : `: ${clip(text)}`}`);
  }
  return { ok, data: result.structuredContent, text, ms, raw: result };
}

const files = path.join(workdir, 'files');
await rm(workdir, { recursive: true, force: true });
await mkdir(files, { recursive: true });
const stamp = new Date().toISOString();
say(`# export_file live pass, ${stamp}`);
say(`code under test: ${execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every fixture below is made and removed by this pass');
say('redacted: email addresses, the account holder display name, the profile photo link, the My Drive root ID, and the home directory (shown as ~)');

const created = []; // Drive ids to delete at the end
process.on('uncaughtException', async (error) => {
  console.error(error);
  say('', `## ABORTED: ${error.message}; deleting the fixtures made so far`);
  try {
    const rescue = await connect('rescue', {});
    for (const id of created) await call(rescue, 'delete_file', { fileId: id });
    await rescue.close();
  } finally {
    process.exit(2);
  }
});
const BOGUS = 'issue-423-no-such-file-id';

// ================= Server A: no GOOGLE_MCP_FILES_DIR
say('', '## Server A: dist/drive/index.js over stdio, GOOGLE_MCP_FILES_DIR unset');
const a = await connect('a', {});
const listed = await a.listTools();
const tool = listed.tools.find((t) => t.name === 'export_file');
say(`tools/list: ${listed.tools.length} tools`);
say(`export_file annotations: ${JSON.stringify(tool?.annotations)}`);
say(`export_file _meta: ${JSON.stringify(tool?._meta)}`);
say(`export_file input: required ${JSON.stringify(tool?.inputSchema.required)}, properties ${JSON.stringify(Object.keys(tool?.inputSchema.properties ?? {}))}, additionalProperties ${JSON.stringify(tool?.inputSchema.additionalProperties)}`);
say(`export_file output: properties ${JSON.stringify(Object.keys(tool?.outputSchema?.properties ?? {}))}`);
check('export_file is listed', tool !== undefined);
// 13 tools + 40 methods at this head (the `counts` pin in src/drive/operations.test.ts).
check('53 tools are served', listed.tools.length === 53, String(listed.tools.length));
check('the inline tools are still listed beside it', ['read_file_content', 'download_file_content'].every((n) => listed.tools.some((t) => t.name === n)));

say('', '### Antecedents: a disposable folder and a native Google Doc inside it');
const folder = await call(a, 'create_file', { title: `issue-423-live-${stamp}`, contentMimeType: 'application/vnd.google-apps.folder' });
const folderId = folder.data.id;
created.push(folderId);
const SENTENCE = 'Issue 423 live pass: the quick brown fox exports a native document.';
const docText = `${SENTENCE}\nSecond line, with non-ASCII: caf\u00e9, \u65e5\u672c\u8a9e, and an emoji \u{1F980}.\n`;
const doc = await call(a, 'create_file', { title: 'issue-423-doc', contentMimeType: 'text/plain', textContent: docText, parentId: folderId });
const docId = doc.data.id;
created.unshift(docId);
check('the antecedent is a native Google Doc', doc.data?.mimeType === 'application/vnd.google-apps.document', doc.data?.mimeType);

say('', '### 1. Export the Doc as PDF into directories that do not exist yet');
const pdfPath = path.join(files, 'nested', 'deeper', 'report.pdf');
const pdf = await call(a, 'export_file', { fileId: docId, mimeType: 'application/pdf', savePath: pdfPath });
check('the call succeeded', pdf.ok, pdf.ok ? '' : pdf.text);
if (pdf.ok) {
  const bytes = await readFile(pdfPath);
  check('the receipt has exactly path, mimeType, and size', JSON.stringify(Object.keys(pdf.data).sort()) === '["mimeType","path","size"]', Object.keys(pdf.data).join(','));
  check('receipt.path is the savePath', pdf.data.path === pdfPath);
  check('receipt.mimeType is the format requested', pdf.data.mimeType === 'application/pdf');
  check('receipt.size equals the file size on disk', pdf.data.size === bytes.byteLength, `${pdf.data.size} vs ${bytes.byteLength}`);
  check('the file starts with %PDF-', bytes.subarray(0, 5).toString('latin1') === '%PDF-', JSON.stringify(bytes.subarray(0, 8).toString('latin1')));
  check('the file ends with %%EOF', bytes.subarray(-8).toString('latin1').includes('%%EOF'));
  const pdfText = execFileSync('pdftotext', [pdfPath, '-']).toString();
  check("pdftotext reads the document's sentence out of the saved PDF", pdfText.includes(SENTENCE), JSON.stringify(pdfText.slice(0, 80)));
  say(`  file(1): ${execFileSync('file', ['-b', pdfPath]).toString().trim()}`);
  say(`  the text content block of the MCP answer, whole: ${pdf.text}`);
  check('the MCP answer carries no content, only the receipt', pdf.text.length < 400 && !pdf.text.includes('%PDF'));
  check('no .part file remains', (await partFiles(files)).length === 0);
  say(`  directory now: ${JSON.stringify(await tree(files))}`);
}

say('', '### 1b. savePath through a symlinked directory: the resolved path is the one written and returned');
const linkIn = path.join(files, 'link-in');
await symlink(path.join(files, 'nested'), linkIn);
const viaLink = await call(a, 'export_file', { fileId: docId, mimeType: 'application/pdf', savePath: path.join(linkIn, 'via-link.pdf') });
if (viaLink.ok) {
  const real = path.join(files, 'nested', 'via-link.pdf');
  check('receipt.path names no symlink: it is the real path', viaLink.data.path === real && (await realpath(viaLink.data.path)) === real, viaLink.data.path.replace(workdir, '<workdir>'));
  check('the file is at the real path, and the receipt size is its size', viaLink.data.size === (await stat(real)).size, `${viaLink.data.size} bytes`);
} else check('the call succeeded', false, viaLink.text);

say('', '### 2. Export the Doc as text/plain; compare to the same export through download_file_content');
const txtPath = path.join(files, 'doc.txt');
const txt = await call(a, 'export_file', { fileId: docId, mimeType: 'text/plain', savePath: txtPath });
const viaInline = await call(a, 'download_file_content', { fileId: docId, exportMimeType: 'text/plain' });
if (txt.ok && viaInline.ok) {
  const saved = await readFile(txtPath);
  const inline = Buffer.from(viaInline.data.content, 'base64');
  check('receipt.size equals the file size on disk', txt.data.size === saved.byteLength, `${txt.data.size} vs ${saved.byteLength}`);
  check('the saved bytes equal the inline export byte for byte', saved.equals(inline), `md5 ${md5(saved)} vs ${md5(inline)}`);
  const normalized = saved.toString('utf8').replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  check('the saved text is the text the Doc was created from', normalized.trimEnd() === docText.trimEnd(), JSON.stringify(normalized.slice(0, 70)));
  say(`  observed: Drive's text/plain export ${saved[0] === 0xef ? 'starts with a UTF-8 BOM' : 'has no BOM'} and uses ${saved.includes('\r\n') ? 'CRLF' : 'LF'} line endings`);
} else check('both exports succeeded', false, `${txt.text} ${viaInline.text}`);

say('', '### 3. Export the Doc as .docx');
const docxPath = path.join(files, 'doc.docx');
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const docx = await call(a, 'export_file', { fileId: docId, mimeType: DOCX, savePath: docxPath });
if (docx.ok) {
  const bytes = await readFile(docxPath);
  check('receipt.size equals the file size on disk', docx.data.size === bytes.byteLength, `${docx.data.size} vs ${bytes.byteLength}`);
  check('receipt.mimeType is the format requested', docx.data.mimeType === DOCX);
  let zipOk = false;
  try {
    zipOk = /No errors detected/.test(execFileSync('unzip', ['-t', docxPath]).toString());
  } catch {}
  check('the file is a complete zip archive (unzip -t)', zipOk);
  say(`  file(1): ${execFileSync('file', ['-b', docxPath]).toString().trim()}`);
} else check('the call succeeded', false, docx.text);

say('', '### 4. A file already at savePath is replaced by the whole export');
const priorPath = path.join(files, 'prior.txt');
await writeFile(priorPath, 'PRIOR CONTENT that the export replaces\n'.repeat(200));
const priorSize = (await stat(priorPath)).size;
const replaced = await call(a, 'export_file', { fileId: docId, mimeType: 'text/plain', savePath: priorPath });
if (replaced.ok) {
  const now = await readFile(priorPath);
  check('the file now holds exactly the export (shorter than what was there, with no tail left over)', now.equals(await readFile(txtPath)), `${priorSize} bytes before, ${now.byteLength} after`);
  check('receipt.size equals the file size on disk', replaced.data.size === now.byteLength);
} else check('the call succeeded', false, replaced.text);

say('', '### 5. Drive refuses the export: savePath is left as it was, and nothing new appears');
const keepPath = path.join(files, 'keep.txt');
const KEEP = 'this file was here before the failed export\n';
await writeFile(keepPath, KEEP);
const blob = await call(a, 'create_file', { title: 'issue-423-blob.txt', contentMimeType: 'text/plain', textContent: 'a plain blob, not a native document\n', parentId: folderId, disableConversionToGoogleType: true });
created.unshift(blob.data.id);
const before5 = JSON.stringify(await tree(files));
const driveRefusals = [
  ['a format Drive cannot convert a Doc to (text/csv), onto an existing file', { fileId: docId, mimeType: 'text/csv', savePath: keepPath }],
  ['a file that is not a native document (a text/plain blob), onto an existing file', { fileId: blob.data.id, mimeType: 'application/pdf', savePath: keepPath }],
  ['a folder, into a directory that does not exist', { fileId: folderId, mimeType: 'application/pdf', savePath: path.join(files, 'never', 'made.pdf') }],
  ['a file ID that does not exist', { fileId: BOGUS, mimeType: 'application/pdf', savePath: path.join(files, 'missing.pdf') }],
];
for (const [label, args] of driveRefusals) {
  const refused = await call(a, 'export_file', args);
  check(`${label}: an error, not a receipt`, !refused.ok && refused.data === undefined);
}
check('keep.txt holds what it held before', (await readFile(keepPath, 'utf8')) === KEEP);
check('the directory is unchanged: no new file, no new directory, no .part', JSON.stringify(await tree(files)) === before5, JSON.stringify(await tree(files)));

say('', '### 6. Destinations refused before Drive is contacted');
say(`Each call names the file ID ${BOGUS}, which Drive answers "File not found" (see 5), so a refusal that names the path shows the path was checked first.`);
const realConfig = path.join(os.homedir(), '.google-mcp');
const probeInConfig = path.join(realConfig, 'issue-423-probe.pdf');
const aliasToConfig = path.join(files, 'alias-into-config.pdf');
await symlink(probeInConfig, aliasToConfig);
const configBefore = JSON.stringify((await readdir(realConfig)).sort());
const before6 = JSON.stringify(await tree(files));
const guardRefusals = [
  ['a relative path', { fileId: BOGUS, mimeType: 'application/pdf', savePath: 'files/report.pdf' }, /absolute/],
  ['a path with ../ that is not absolute', { fileId: BOGUS, mimeType: 'application/pdf', savePath: '../report.pdf' }, /absolute/],
  ["a new file inside the suite's config directory", { fileId: BOGUS, mimeType: 'application/pdf', savePath: probeInConfig }, /may not reach the suite's credentials/],
  ['a dangling symlink that points into the config directory', { fileId: BOGUS, mimeType: 'application/pdf', savePath: aliasToConfig }, /may not reach the suite's credentials/],
  ['a directory', { fileId: BOGUS, mimeType: 'application/pdf', savePath: path.join(files, 'nested') }, /it is a directory/],
  ['an unknown input key', { fileId: BOGUS, mimeType: 'application/pdf', savePath: path.join(files, 'x.pdf'), overwrite: false }, /./],
  ['no mimeType', { fileId: BOGUS, savePath: path.join(files, 'x.pdf') }, /mimeType/],
  ['no savePath', { fileId: BOGUS, mimeType: 'application/pdf' }, /savePath/],
];
for (const [label, args, expected] of guardRefusals) {
  const refused = await call(a, 'export_file', args);
  check(`${label} is refused, and the error is about the input, not Drive's "File not found"`, !refused.ok && expected.test(refused.text) && !/File not found/i.test(refused.text));
}
check('nothing was written into the config directory', !(await exists(probeInConfig)) && JSON.stringify((await readdir(realConfig)).sort()) === configBefore);
check('the working directory is unchanged', JSON.stringify(await tree(files)) === before6);

// ================= Drive's export limit
say('', "### 7. Drive's export limit: Sheets whose CSV export is under and over 10 MB");
const hex = (n) => createHash('sha256').update(String(n)).digest('hex');
function csvOf(rows) {
  const lines = [];
  for (let i = 0; i < rows; i++) {
    const h = hex(i) + hex(-i - 1);
    lines.push(`r${String(i).padStart(7, '0')},x${h.slice(0, 22)},y${h.slice(22, 44)},z${h.slice(44, 66)},w${h.slice(66, 88)}`);
  }
  return `${lines.join('\n')}\n`;
}
async function sheetCase(label, rows, { byRest = false } = {}) {
  const csv = csvOf(rows);
  say('', `#### ${label}: ${rows} rows, ${Buffer.byteLength(csv)} bytes of CSV, converted to a Google Sheet`);
  if (byRest) {
    // An MCP request this large is past the stdio transport's 10 MiB message limit, so this one
    // antecedent is uploaded with the suite's own auth module and the Drive client directly.
    const { authorizedClient } = await import(path.join(worktree, 'dist/auth/oauth.js'));
    const driveModule = await import(path.join(worktree, 'node_modules/@googleapis/drive/build/index.js'));
    const driveClient = driveModule.drive ?? driveModule.default.drive;
    const rest = driveClient({ version: 'v3', auth: await authorizedClient('agents') });
    const started = Date.now();
    const res = await rest.files.create({
      requestBody: { name: `issue-423-sheet-${rows}`, parents: [folderId], mimeType: 'application/vnd.google-apps.spreadsheet' },
      media: { mimeType: 'text/csv', body: csv },
      fields: 'id,mimeType',
    });
    created.unshift(res.data.id);
    say(`> [adjacent API, outside the served surface] files.create uploadType=multipart, text/csv converted to a Sheet`, `< ${res.status} in ${Date.now() - started} ms: ${JSON.stringify(res.data)}`);
    check('the antecedent is a native Google Sheet', res.data.mimeType === 'application/vnd.google-apps.spreadsheet', res.data.mimeType);
    return { id: res.data.id, csv };
  }
  const sheet = await call(a, 'create_file', { title: `issue-423-sheet-${rows}`, contentMimeType: 'text/csv', textContent: csv, parentId: folderId });
  if (!sheet.ok) {
    check('the Sheet was created', false, sheet.text);
    return undefined;
  }
  created.unshift(sheet.data.id);
  check('the antecedent is a native Google Sheet', sheet.data.mimeType === 'application/vnd.google-apps.spreadsheet', sheet.data.mimeType);
  return { id: sheet.data.id, csv };
}

const under = await sheetCase('under the limit', 80_000);
if (under) {
  const underPath = path.join(files, 'sheet-under.csv');
  const res = await call(a, 'export_file', { fileId: under.id, mimeType: 'text/csv', savePath: underPath });
  check('the export succeeded', res.ok, res.ok ? '' : res.text);
  if (res.ok) {
    const saved = await readFile(underPath);
    check('receipt.size equals the file size on disk', res.data.size === saved.byteLength, `${res.data.size} vs ${saved.byteLength}`);
    const asLf = saved.toString('utf8').replaceAll('\r\n', '\n');
    const same = asLf.trimEnd() === under.csv.trimEnd();
    check('every row uploaded came back, in order (line endings aside)', same, `saved md5 ${md5(saved)}; ${asLf.trimEnd().split('\n').length} lines; ${saved.includes('\r\n') ? 'CRLF' : 'LF'} line endings`);
    const inline = await call(a, 'download_file_content', { fileId: under.id, exportMimeType: 'text/csv' }, { quiet: true });
    if (inline.ok) {
      const bytes = Buffer.from(inline.data.content, 'base64');
      check('the saved bytes equal the same export through download_file_content', saved.equals(bytes), `md5 ${md5(saved)} vs ${md5(bytes)}, ${bytes.byteLength} bytes`);
    } else say(`  observed: download_file_content answered an error for the same export: ${clip(inline.text)}`);
    check('no .part file remains', (await partFiles(files)).length === 0);
  }
}

const over = await sheetCase('over the limit', 120_000, { byRest: true });
if (over) {
  const overPath = path.join(files, 'sheet-over.csv');
  const overKeep = path.join(files, 'sheet-over-existing.csv');
  await writeFile(overKeep, KEEP);
  const before7 = JSON.stringify(await tree(files));
  const res = await call(a, 'export_file', { fileId: over.id, mimeType: 'text/csv', savePath: overPath });
  if (res.ok) {
    const saved = await readFile(overPath);
    const whole = saved.toString('utf8').replaceAll('\r\n', '\n').trimEnd() === over.csv.trimEnd();
    say(`  OBSERVED: Drive did NOT refuse. Saved ${saved.byteLength} bytes; the receipt says ${res.data.size}; ${whole ? 'the content is whole' : 'THE CONTENT IS NOT THE WHOLE SHEET'}.`);
    check('Drive refuses an export over 10 MB (as the docs in this change say)', false, `saved ${saved.byteLength} bytes, whole: ${whole}`);
  } else {
    check('Drive refused the export, and the call returned an error, not a receipt', res.data === undefined);
    check("the error is Drive's size refusal", /too large/i.test(res.text) && /exportSizeLimitExceeded/.test(res.text), 'reason exportSizeLimitExceeded');
    const again = await call(a, 'export_file', { fileId: over.id, mimeType: 'text/csv', savePath: overKeep });
    check('the same refusal onto an existing file leaves that file as it was', !again.ok && (await readFile(overKeep, 'utf8')) === KEEP);
    check('nothing was written: no file at savePath, no .part', !(await exists(overPath)) && JSON.stringify(await tree(files)) === before7);
  }
}
await a.close();

// ================= Server B: GOOGLE_MCP_FILES_DIR set
say('', `## Server B: the same build with GOOGLE_MCP_FILES_DIR=${files}`);
const b = await connect('b', { GOOGLE_MCP_FILES_DIR: files });
const outside = path.join(workdir, 'outside');
await mkdir(outside);
await symlink(outside, path.join(files, 'link-out'));
const beforeB = JSON.stringify(await tree(workdir));
const escapes = [
  ['a path outside the directory', path.join(outside, 'escaped.pdf')],
  ['a ../ path that leaves the directory, sent with the ../ in it', `${files}/../outside/escaped.pdf`],
  ['a path through a symlink that points out of the directory', path.join(files, 'link-out', 'escaped.pdf')],
];
for (const [label, savePath] of escapes) {
  const refused = await call(b, 'export_file', { fileId: BOGUS, mimeType: 'application/pdf', savePath });
  check(`${label} is refused before Drive is contacted`, !refused.ok && /is outside GOOGLE_MCP_FILES_DIR/.test(refused.text) && !/File not found/i.test(refused.text));
}
check('nothing was written anywhere', JSON.stringify(await tree(workdir)) === beforeB && (await readdir(outside)).length === 0);
const insidePath = path.join(files, 'inside', 'report.pdf');
const inside = await call(b, 'export_file', { fileId: docId, mimeType: 'application/pdf', savePath: insidePath });
check('a path inside the directory is written', inside.ok && inside.data.path === insidePath && inside.data.size === (await stat(insidePath)).size, inside.ok ? `${inside.data.size} bytes` : inside.text);

// ================= Server D: the shared HTTP host, built from the same head
{
  const free = (port) => new Promise((resolve) => {
    const probe = net.createServer().once('error', () => resolve(false)).once('listening', () => probe.close(() => resolve(true))).listen(port, '127.0.0.1');
  });
  let port = 44423;
  while (!(await free(port))) port += 1;
  say('', `## Server D: dist/host/index.js (google-mcp-host) from the same build, on 127.0.0.1:${port}, serving the test account only`);
  say('A second, throwaway host process; the long-running host on this machine is not touched.');
  const token = randomBytes(24).toString('hex');
  const host = spawn('node', [path.join(worktree, 'dist/host/index.js'), '--port', String(port), '--account', 'agents'], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_HOST_TOKEN: token },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let hostLog = '';
  host.stderr.on('data', (chunk) => { hostLog += chunk; });
  const exited = new Promise((resolve) => host.on('exit', resolve));
  try {
    for (let i = 0; i < 100 && !/listening on/.test(hostLog); i++) await new Promise((r) => setTimeout(r, 100));
    say(`  host log: ${hostLog.split('\n')[0]}`);
    const { StreamableHTTPClientTransport } = await import(path.join(sdk, 'client/streamableHttp.js'));
    const d = new Client({ name: 'issue-423-live-pass-d', version: '0' });
    await d.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/agents/drive`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    const viaHost = await d.listTools();
    const hostTool = viaHost.tools.find((t) => t.name === 'export_file');
    say(`tools/list over HTTP: ${viaHost.tools.length} tools`);
    check('the host serves export_file with the same annotations and input schema as the stdio server', hostTool !== undefined && JSON.stringify(hostTool.annotations) === JSON.stringify(tool?.annotations) && JSON.stringify(hostTool.inputSchema) === JSON.stringify(tool?.inputSchema));
    const hostPath = path.join(files, 'via-host', 'report.pdf');
    const res = await call(d, 'export_file', { fileId: docId, mimeType: 'application/pdf', savePath: hostPath });
    if (res.ok) {
      const bytes = await readFile(hostPath);
      check('through the host: receipt.size equals the file size on disk, and the file is a PDF', res.data.size === bytes.byteLength && bytes.subarray(0, 5).toString('latin1') === '%PDF-', `${res.data.size} vs ${bytes.byteLength}`);
    } else check('the call through the host succeeded', false, res.text);
    const refused = await call(d, 'export_file', { fileId: BOGUS, mimeType: 'application/pdf', savePath: path.join(os.homedir(), '.google-mcp', 'issue-423-probe.pdf') });
    check("through the host: a path inside the suite's config directory is refused before Drive is contacted", !refused.ok && /may not reach the suite's credentials/.test(refused.text) && !(await exists(path.join(os.homedir(), '.google-mcp', 'issue-423-probe.pdf'))));
    check('no .part file remains', (await partFiles(files)).length === 0);
    await d.close();
  } finally {
    host.kill('SIGTERM');
    const code = await exited;
    say(`  the throwaway host was stopped (exit ${code}); port ${port} is free again: ${await free(port)}`);
  }
}

// ================= Cleanup (through server B)
say('', '## Cleanup: every Drive fixture deleted, then read back');
for (const id of created) {
  const gone = await call(b, 'delete_file', { fileId: id });
  check(`delete_file ${id}`, gone.ok);
}
for (const id of created) {
  const after = await call(b, 'get_file_metadata', { fileId: id });
  check(`${id} is gone`, !after.ok && /not found/i.test(after.text));
}
await b.close();

// ================= Server C: a throwaway config directory, to aim at a token file safely
say('', '## Server C: the same build with GOOGLE_MCP_DIR pointed at a throwaway config directory');
say('The credentials in it are fakes, so a call that got past the guard would fail at Google sign-in instead of overwriting a real token.');
const fakeConfig = path.join(workdir, 'fake-config');
await mkdir(path.join(fakeConfig, 'tokens'), { recursive: true });
await writeFile(path.join(fakeConfig, 'client_secret.json'), '{"installed":{"client_id":"fake","client_secret":"fake"}}');
const fakeToken = path.join(fakeConfig, 'tokens', 'agents.json');
const FAKE_TOKEN = '{"refresh_token":"fake-refresh","access_token":"fake-access"}';
await writeFile(fakeToken, FAKE_TOKEN);
const c = await connect('c', { GOOGLE_MCP_DIR: fakeConfig });
const aliasToToken = path.join(files, 'alias-to-token.pdf');
await symlink(fakeToken, aliasToToken);
const aliasToDir = path.join(files, 'cfg');
await symlink(fakeConfig, aliasToDir);
const beforeC = JSON.stringify(await tree(fakeConfig));
const credentialTargets = [
  ["the account's token file", fakeToken],
  ['a symlink alias to the token file', aliasToToken],
  ['a new file reached through a symlink to the config directory', path.join(aliasToDir, 'new.pdf')],
  ['the client secret', path.join(fakeConfig, 'client_secret.json')],
];
for (const [label, savePath] of credentialTargets) {
  const refused = await call(c, 'export_file', { fileId: BOGUS, mimeType: 'application/pdf', savePath });
  check(`${label} is refused`, !refused.ok && /may not reach the suite's credentials/.test(refused.text));
}
check('the token file is byte for byte what it was', (await readFile(fakeToken, 'utf8')) === FAKE_TOKEN);
check('the config directory is unchanged', JSON.stringify(await tree(fakeConfig)) === beforeC, beforeC);
await c.close();

say('', '## Result');
say(failures.length === 0 ? 'every check passed' : `${failures.length} check(s) FAILED:\n- ${failures.join('\n- ')}`);
say(`local files at the end, before the working directory is removed: ${JSON.stringify(await tree(files))}`);
await rm(workdir, { recursive: true, force: true });
say(`working directory removed: ${!(await exists(workdir))}`);
process.exit(failures.length === 0 ? 0 : 1);
