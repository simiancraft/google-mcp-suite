// Offline probe of the head's MIME wording for update_file_from_path. Nothing here contacts Google:
// schemas are called directly, compiled files are compared, and the built stdio server is started
// on a throwaway config directory with a made-up client secret and token (as the CI image smoke
// test does), then asked only for tools/list.
// It answers three questions:
//   1. Is the head's commit text only? (compiled code, schema decisions, and the wire, against the commit before)
//   2. Does every place that states the MIME contract now say the same thing, with the overstatement gone?
//   3. Is the code that sends requests the same as at the feature commit's merge (fc33d48)?
// Usage: node mime-text-offline-probe.mjs <checkout built at the head> <checkout built at the commit before> <checkout built at fc33d48>
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const [head, base, first] = process.argv.slice(2);
const failures = [];
const say = (...lines) => console.log(lines.join('\n'));
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args]).toString().trim();
const rev = (dir) => git(dir, 'rev-parse', 'HEAD');
const sha = (text) => createHash('sha256').update(text).digest('hex');

say('# update_file_from_path: the MIME wording at the head, offline');
say(`date: ${new Date().toISOString()}   node ${process.version}`);
say(`head:              ${rev(head)}`);
say(`the commit before: ${rev(base)}`);
say(`the merge of main: ${rev(first)}  (where the transfer, fault, and inline-cap captures were first made)`);
for (const dir of [head, base, first]) check(`${rev(dir).slice(0, 7)}: the checkout has no tracked change`, git(dir, 'status', '--porcelain', '--untracked-files=no') === '');

const work = await mkdtemp(path.join(os.tmpdir(), 'issue-425-offline-'));
const local = path.join(work, 'note.csv');
await writeFile(local, 'issue,pass\n425,offline\n');

// ---------------------------------------------------------------- 1. what the commit changes
say('', `## 1. What the head's commit changes (git diff --stat ${rev(base).slice(0, 7)} ${rev(head).slice(0, 7)})`);
say(git(head, 'diff', '--stat', rev(base), rev(head)));
const changed = git(head, 'diff', '--name-only', rev(base), rev(head)).split('\n');
check('six files change, all under src/drive', changed.length === 6 && changed.every((f) => f.startsWith('src/drive/')), changed.join(', '));
check('no test file changes', changed.every((f) => !f.endsWith('.test.ts')));

// ---------------------------------------------------------------- 2. the input schema decides the same
const VALUES = [
  'application/vnd.google-apps.document',
  'Application/Vnd.Google-Apps.Document',
  'APPLICATION/VND.GOOGLE-APPS.SPREADSHEET',
  'application/vnd.Google-apps.folder',
  'application/VND.google-apps.presentation',
  'text/csv',
  'Text/CSV',
  'application/octet-stream',
  'binary/octet-stream',
  'application/vnd.google-earth.kml+xml',
  'application/vnd.google-appsXdocument',
  'text/plain; charset=utf-8',
  undefined,
];
async function schemaTable(dir) {
  const { schema } = await import(path.join(dir, 'dist/drive/methods/update_file_from_path/schema.js'));
  return VALUES.map((mimeType) => {
    const parsed = schema.input.safeParse(mimeType === undefined ? { fileId: 'F1', path: local } : { fileId: 'F1', path: local, mimeType });
    return parsed.success
      ? { mimeType, accepted: true, parsed: parsed.data.mimeType }
      : { mimeType, accepted: false, message: parsed.error.issues.map((i) => i.message).join('; ') };
  });
}
const row = (r) => (r.accepted ? `accepted, parsed value ${JSON.stringify(r.parsed)}` : `REFUSED: ${r.message}`);
say('', '## 2. schema.input.safeParse({ fileId: "F1", path, mimeType }) from the build of the commit before and of the head');
const before = await schemaTable(base);
const after = await schemaTable(head);
for (const [i, mimeType] of VALUES.entries()) say(`${JSON.stringify(mimeType) ?? '(mimeType omitted)'}`, `    before: ${row(before[i])}`, `    head:   ${row(after[i])}`);
check('every row is answered the same by both builds: the schema decides nothing differently', JSON.stringify(before) === JSON.stringify(after));
const at = (mimeType) => after.find((r) => r.mimeType === mimeType);
check('head: the five Workspace spellings are refused with the Workspace message', VALUES.slice(0, 5).every((m) => !at(m).accepted && /must not be a Google Workspace type/.test(at(m).message)));
check('head: application/octet-stream and binary/octet-stream are accepted (the head words the contract; it adds no refusal)', at('application/octet-stream').accepted && at('binary/octet-stream').accepted);

// ---------------------------------------------------------------- 3. compiled code
const stripComments = (js) => js.split('\n').filter((line) => !/^\s*\/\//.test(line)).join('\n');
const read = (dir, file) => readFile(path.join(dir, file), 'utf8');
const distDiff = (a, b) => execFileSync('sh', ['-c', `diff -rq '${a}/dist' '${b}/dist' | sed "s#${a}/##g; s#${b}/##g"; true`]).toString().trim();
say('', '## 3. The compiled files: the commit before against the head');
const diffBase = distDiff(base, head);
say('every compiled file that differs (diff -rq dist dist):', diffBase || '(none)');
const differing = diffBase.split('\n').map((line) => line.match(/^Files (\S+) and/)?.[1]).filter(Boolean);
check('every differing compiled file is under dist/drive/methods/update_file_from_path/', differing.length > 0 && differing.length === diffBase.split('\n').length && differing.every((f) => f.startsWith('dist/drive/methods/update_file_from_path/')), `${differing.length} files`);
{
  const file = 'dist/drive/methods/update_file_from_path/handler.js';
  const [a, b] = await Promise.all([read(base, file), read(head, file)]);
  say(`${file}: sha256 before ${sha(a).slice(0, 12)}, head ${sha(b).slice(0, 12)}`);
  check('handler.js differs from the commit before in // comment lines only', a !== b && stripComments(a) === stripComments(b));
}
// index.js and schema.js: replace the one changed string literal by a marker and compare the rest.
const { update_file_from_path: opBefore } = await import(path.join(base, 'dist/drive/methods/update_file_from_path/index.js'));
const { update_file_from_path: opAfter } = await import(path.join(head, 'dist/drive/methods/update_file_from_path/index.js'));
const fieldOf = (op) => op.schema.input.shape.mimeType.description;
check('the operation objects differ in the description only (annotations, source, and handler source are the same)',
  JSON.stringify(opBefore.annotations) === JSON.stringify(opAfter.annotations) && opBefore.source === opAfter.source &&
  stripComments(opBefore.handler.toString()) === stripComments(opAfter.handler.toString()) && opBefore.description !== opAfter.description);
check('the mimeType field text differs between the builds', fieldOf(opBefore) !== fieldOf(opAfter));

say('', '## 4. The compiled files that send requests: the merge of main (fc33d48) against the head');
const diffFirst = distDiff(first, head);
say('every compiled file that differs (diff -rq dist dist):', diffFirst || '(none)');
const differingFirst = diffFirst.split('\n').map((line) => line.match(/^Files (\S+) and/)?.[1]).filter(Boolean);
check('every differing compiled file is under dist/drive/methods/update_file_from_path/', differingFirst.length > 0 && differingFirst.length === diffFirst.split('\n').length && differingFirst.every((f) => f.startsWith('dist/drive/methods/update_file_from_path/')), `${differingFirst.length} files`);
for (const file of [
  'dist/drive/methods/update_file_from_path/handler.js',
  'dist/drive/lib/upload.js',
  'dist/drive/lib/content.js',
  'dist/drive/lib/file.js',
  'dist/auth/files.js',
  'dist/lib/limits.js',
  'dist/lib/server.js',
  'dist/drive/tools/upload_file_revision/handler.js',
  'dist/drive/methods/update_file/handler.js',
  'dist/drive/methods/update_file/schema.js',
  'dist/drive/methods/create_file_from_path/handler.js',
  'dist/drive/methods/create_file_from_path/schema.js',
  'dist/drive/methods/registry.js',
  'dist/drive/instructions.js',
]) {
  const [a, b] = await Promise.all([read(first, file), read(head, file)]);
  const identical = a === b;
  const codeIdentical = stripComments(a) === stripComments(b);
  say(`${file}: ${identical ? 'byte-identical' : codeIdentical ? 'differs in // comment lines only' : 'CODE DIFFERS'}  (sha256 fc33d48 ${sha(a).slice(0, 12)}, head ${sha(b).slice(0, 12)})`);
  check(`${file.replace('dist/', '')} has the same code at fc33d48 and at the head`, codeIdentical);
}
{
  const file = 'dist/drive/methods/update_file_from_path/schema.js';
  const [a, b] = await Promise.all([read(first, file), read(head, file)]);
  say('schema.js, fc33d48 against the head (diff of the compiled files):');
  await writeFile(path.join(work, 'a.js'), a);
  await writeFile(path.join(work, 'b.js'), b);
  say(execFileSync('sh', ['-c', `diff '${work}/a.js' '${work}/b.js'; true`]).toString().trimEnd());
}

// ---------------------------------------------------------------- 5. the wire
const sdk = path.join(head, 'node_modules/@modelcontextprotocol/sdk/dist/esm');
const { Client } = await import(path.join(sdk, 'client/index.js'));
const { StdioClientTransport } = await import(path.join(sdk, 'client/stdio.js'));
const config = path.join(work, 'config');
await mkdir(path.join(config, 'tokens'), { recursive: true });
await writeFile(path.join(config, 'client_secret.json'), '{"installed":{"client_id":"probe","client_secret":"probe"}}');
await writeFile(path.join(config, 'tokens/probe.json'), '{"refresh_token":"probe","access_token":"probe"}');
async function connect(dir) {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [path.join(dir, 'dist/drive/index.js')],
    env: { PATH: process.env.PATH, HOME: work, GOOGLE_MCP_DIR: config, GOOGLE_MCP_ACCOUNT: 'probe' },
    stderr: 'inherit',
  });
  const client = new Client({ name: 'issue-425-offline-probe', version: '0' });
  await client.connect(transport);
  return client;
}
say('', '## 5. tools/list from each built server (dist/drive/index.js over stdio; a made-up account, no network)');
const wire = {};
for (const [label, dir] of [['before', base], ['head', head]]) {
  const client = await connect(dir);
  const { tools } = await client.listTools();
  const tool = tools.find((t) => t.name === 'update_file_from_path');
  wire[label] = { tools, tool, instructions: client.getInstructions() };
  say(`### ${label}: ${tools.length} tools`, `description: ${tool.description}`, `inputSchema.properties.mimeType: ${JSON.stringify(tool.inputSchema.properties.mimeType)}`);
  await client.close();
}
const d = wire.head.tool.description;
const f = wire.head.tool.inputSchema.properties.mimeType.description;
const OVERSTATED = [
  "a given mimeType becomes the file's MIME type",
  "it becomes the file's MIME type",
  "Drive stores it as the file's MIME type",
  "Drive stores the upload's content type as the file's MIME type",
];
check('head: the description says omitting mimeType keeps the type', d.includes('Omit mimeType to keep the MIME type the file has now.'));
check('head: the description says Drive sets the type from a given mimeType, that a different type such as text/csv replaces it, and that application/octet-stream leaves it',
  d.includes("A given mimeType is sent as the content type of the new data, and Drive sets the file's MIME type from it: a different type such as text/csv replaces the file's type, while application/octet-stream leaves the type as it is."));
check('head: the description says the returned mimeType is the type the file has afterwards', d.includes('The returned mimeType is the type the file has afterwards.'));
check('head: the description still sends other metadata changes to update_file', d.endsWith('Other metadata changes are update_file.'));
check('head: the description no longer says a given mimeType becomes the type', OVERSTATED.every((s) => !d.includes(s)));
check('before: the description did say it', wire.before.tool.description.includes(OVERSTATED[0]));
check('head: the mimeType field says omitted keeps, a different type such as text/csv replaces, and application/octet-stream does not',
  f.includes('When omitted, the file keeps the MIME type it has now.') &&
  f.includes("When given, Drive sets the file's MIME type from it: a different type such as text/csv replaces the current one; application/octet-stream does not, and the file keeps its type."));
check('head: the mimeType field no longer says a given type becomes the type', OVERSTATED.every((s) => !f.includes(s)));
check('before: the mimeType field did say it', wire.before.tool.inputSchema.properties.mimeType.description.includes(OVERSTATED[1]));
const others = (tools) => JSON.stringify(tools.filter((t) => t.name !== 'update_file_from_path'));
check('every other tool is listed byte for byte the same by both builds', others(wire.before.tools) === others(wire.head.tools), `${wire.head.tools.length - 1} tools`);
const strip = (tool) => JSON.stringify({ ...tool, description: '', inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, mimeType: { ...tool.inputSchema.properties.mimeType, description: '' } } } });
check('update_file_from_path differs on the wire in those two texts only (annotations, source, pattern, required keys, and output schema the same)', strip(wire.before.tool) === strip(wire.head.tool));
check('the served instructions are the same in both builds', wire.before.instructions === wire.head.instructions && (wire.head.instructions ?? '').includes('update_file_from_path'));

// ---------------------------------------------------------------- 6. the tracked text
say('', '## 6. The places that state the contract, in the head checkout');
const capabilities = await read(head, 'src/drive/CAPABILITIES.md');
check('src/drive/CAPABILITIES.md carries the served description word for word', capabilities.includes(`| ${d} |`));
// git grep exits 1 when nothing matches; that is the answer wanted here, not a failure.
const grep = (pattern) => {
  try {
    return execFileSync('git', ['-C', head, 'grep', '-n', '-I', '-F', '-e', pattern, '--', '.']).toString().trim();
  } catch (error) {
    if (error.status === 1) return '';
    throw error;
  }
};
for (const phrase of ["becomes the file's MIME type", 'stores it as the file', "stores the upload's content type"]) {
  const hits = grep(phrase);
  say(`git grep -F "${phrase}": ${hits ? `\n${hits}` : 'no match in any tracked file'}`);
  check(`no tracked file still says "${phrase}"`, hits === '');
}
// The overstatement wrapped across lines in the Markdown at the commit before; look for it with the wrapping removed.
const flat = async (dir, file) => (await read(dir, file)).replace(/\s+/g, ' ');
for (const [file, was] of [
  ['src/drive/README.md', "Give one and it becomes the file's MIME type"],
  ['src/drive/COVERAGE.md', "Drive stores it as the file's MIME type"],
]) {
  check(`${file}: the commit before said "${was}"; the head does not`, (await flat(base, file)).includes(was) && !(await flat(head, file)).includes(was));
}
const readme = await flat(head, 'src/drive/README.md');
const coverage = await flat(head, 'src/drive/COVERAGE.md');
check('README: omitted keeps; a differing type can change it; the exception is application/octet-stream (or binary/octet-stream); the result carries the type after the call',
  readme.includes('Omit `mimeType` and the file keeps the type it has now.') &&
  readme.includes('A type that differs from the current one can change it') &&
  readme.includes('given `application/octet-stream` (or `binary/octet-stream`), Drive replaces the content and leaves the file\'s type as it is, so this method cannot set a file of another type back to `application/octet-stream`') &&
  readme.includes('The `mimeType` in the result is the type the file has after the call.'));
check('COVERAGE: Drive sets the type from it; application/octet-stream is not applied; the observation and its limits are recorded',
  coverage.includes("`mimeType` is sent as the upload's content type, and Drive sets the file's MIME type from it.") &&
  coverage.includes('Drive does not apply `application/octet-stream`') &&
  coverage.includes('no type beyond those twelve was tried, and why Drive leaves the type alone is not known') &&
  coverage.includes('The File in the answer carries the type the file has afterwards.'));
const handlerSource = await read(head, 'src/drive/methods/update_file_from_path/handler.ts');
check('handler.ts comment: a given mimeType can change the type, and application/octet-stream does not', handlerSource.replace(/\s+\/\/\s*/g, ' ').includes('a given mimeType can change it (application/octet-stream does not)'));

await rm(work, { recursive: true, force: true });
say('', failures.length ? `## verdict FAIL: ${failures.length} check(s) failed: ${failures.join('; ')}` : '## verdict PASS: every check passed');
process.exit(failures.length ? 1 : 0);
