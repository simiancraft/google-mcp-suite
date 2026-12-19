// Offline before/after probe of the update_file_from_path MIME contract. Nothing here contacts
// Google: the schema is called directly, and the built stdio server is started on a throwaway
// config directory with a made-up client secret and token (as the CI image smoke test does), then
// asked only for tools/list and for calls its input schema refuses before any handler runs.
// Usage: node mime-contract-offline-probe.mjs <checkout built at the head> <checkout built at the commit before>
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const [head, base] = process.argv.slice(2);
const failures = [];
const say = (...lines) => console.log(lines.join('\n'));
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};
const rev = (dir) => execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD']).toString().trim();
const sha = (text) => createHash('sha256').update(text).digest('hex');

say('# update_file_from_path: the MIME contract before and after, offline');
say(`date: ${new Date().toISOString()}   node ${process.version}`);
say(`after  (head):   ${rev(head)}`);
say(`before (parent): ${rev(base)}`);

const work = await mkdtemp(path.join(os.tmpdir(), 'issue-425-offline-'));
const local = path.join(work, 'note.csv');
await writeFile(local, 'issue,pass\n425,offline\n');

// ---------------------------------------------------------------- 1. the input schema, called directly
const VALUES = [
  ['application/vnd.google-apps.document', 'a Workspace type, lower case'],
  ['Application/Vnd.Google-Apps.Document', 'a Workspace type, mixed case'],
  ['APPLICATION/VND.GOOGLE-APPS.SPREADSHEET', 'a Workspace type, upper case'],
  ['application/vnd.Google-apps.folder', 'a Workspace type, one capital'],
  ['application/VND.google-apps.presentation', 'a Workspace type, capitals in the tree only'],
  ['text/csv', 'a blob type'],
  ['Text/CSV', 'a blob type, mixed case'],
  ['application/vnd.google-earth.kml+xml', 'a Google type outside the Workspace prefix'],
  ['application/vnd.google-appsXdocument', 'a near miss of the prefix (no dot after apps)'],
  ['text/plain; charset=utf-8', 'a type with parameters'],
];
const WORKSPACE = /must not be a Google Workspace type/;
async function schemaTable(dir, method) {
  const { schema } = await import(path.join(dir, `dist/drive/methods/${method}/schema.js`));
  return VALUES.map(([mimeType]) => {
    const args = method === 'update_file_from_path' ? { fileId: 'F1', path: local, mimeType } : { name: 'n', path: local, mimeType };
    const parsed = schema.input.safeParse(args);
    return parsed.success
      ? { mimeType, accepted: true, forwarded: parsed.data.mimeType }
      : { mimeType, accepted: false, message: parsed.error.issues.map((i) => i.message).join('; ') };
  });
}
const row = (r) => (r.accepted ? `accepted, parsed value ${JSON.stringify(r.forwarded)}` : `REFUSED: ${r.message}`);

say('', '## 1. schema.input.safeParse({ fileId: "F1", path, mimeType }) from each build of dist/drive/methods/update_file_from_path/schema.js');
const before = await schemaTable(base, 'update_file_from_path');
const after = await schemaTable(head, 'update_file_from_path');
for (const [i, [mimeType, what]] of VALUES.entries()) {
  say(`${JSON.stringify(mimeType)}  [${what}]`, `    before: ${row(before[i])}`, `    after:  ${row(after[i])}`);
}
const at = (table, mimeType) => table.find((r) => r.mimeType === mimeType);
const MIXED = VALUES.slice(1, 5).map(([m]) => m);
check('before: every mixed-case Workspace type passes the schema (the gap)', MIXED.every((m) => at(before, m).accepted));
check('after: every mixed-case Workspace type is refused with the Workspace message', MIXED.every((m) => !at(after, m).accepted && WORKSPACE.test(at(after, m).message)));
check('the lower-case Workspace type is refused in both', [before, after].every((t) => !at(t, VALUES[0][0]).accepted && WORKSPACE.test(at(t, VALUES[0][0]).message)));
check('after: a blob type is accepted and its value is not rewritten, in either case', at(after, 'text/csv').forwarded === 'text/csv' && at(after, 'Text/CSV').forwarded === 'Text/CSV');
check('after: types outside the application/vnd.google-apps. prefix are still accepted', at(after, 'application/vnd.google-earth.kml+xml').accepted && at(after, 'application/vnd.google-appsXdocument').accepted);
check('a type with parameters is refused in both, for its shape', [before, after].every((t) => /type\/subtype/.test(at(t, 'text/plain; charset=utf-8').message ?? '')));
check('the only rows that differ between the builds are the four mixed-case Workspace types', VALUES.every(([m]) => MIXED.includes(m) !== (JSON.stringify(at(before, m)) === JSON.stringify(at(after, m)))));

say('', '## 2. create_file_from_path is left as it was: the same table from each build of its schema');
const createBefore = await schemaTable(base, 'create_file_from_path');
const createAfter = await schemaTable(head, 'create_file_from_path');
for (const [i, [mimeType]] of VALUES.entries()) say(`${JSON.stringify(mimeType)}  before: ${row(createBefore[i])}   after: ${row(createAfter[i])}`);
check('create_file_from_path answers every row the same in both builds', JSON.stringify(createBefore) === JSON.stringify(createAfter));
say(`  observed: create_file_from_path accepts the mixed-case Workspace types in both builds (${MIXED.filter((m) => at(createAfter, m).accepted).length} of ${MIXED.length}); this change does not touch it`);

// ---------------------------------------------------------------- 3. compiled code
say('', '## 3. The compiled files: what differs between the two builds');
const stripComments = (js) => js.split('\n').filter((line) => !/^\s*\/\//.test(line)).join('\n');
for (const file of [
  'dist/drive/methods/update_file_from_path/handler.js',
  'dist/drive/lib/upload.js',
  'dist/drive/lib/content.js',
  'dist/drive/methods/create_file_from_path/schema.js',
  'dist/drive/methods/create_file_from_path/handler.js',
  'dist/drive/methods/update_file/schema.js',
  'dist/drive/tools/upload_file_revision/handler.js',
  'dist/auth/files.js',
  'dist/drive/instructions.js',
]) {
  const [a, b] = await Promise.all([readFile(path.join(base, file), 'utf8'), readFile(path.join(head, file), 'utf8')]);
  const identical = a === b;
  const codeIdentical = stripComments(a) === stripComments(b);
  say(`${file}: ${identical ? 'byte-identical' : codeIdentical ? 'differs in // comment lines only' : 'CODE DIFFERS'}  (sha256 before ${sha(a).slice(0, 12)}, after ${sha(b).slice(0, 12)})`);
  check(`${path.basename(path.dirname(file))}/${path.basename(file)} has the same code in both builds`, codeIdentical);
}
const changedDist = execFileSync('sh', ['-c', `diff -rq '${base}/dist' '${head}/dist' | sed "s#${base}/##; s#${head}/##"`]).toString().trim();
say('every compiled file that differs between the builds (diff -rq dist dist):', changedDist || '(none)');

// ---------------------------------------------------------------- 4. the wire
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
say('', '## 4. tools/list from each built server (dist/drive/index.js over stdio; a made-up account, no network)');
const wire = {};
for (const [label, dir] of [['before', base], ['after', head]]) {
  const client = await connect(dir);
  const { tools } = await client.listTools();
  const tool = tools.find((t) => t.name === 'update_file_from_path');
  wire[label] = { client, tools, tool };
  say(`### ${label}: ${tools.length} tools`, `description: ${tool.description}`, `inputSchema.properties.mimeType: ${JSON.stringify(tool.inputSchema.properties.mimeType)}`);
}
const d = wire.after.tool.description;
const f = wire.after.tool.inputSchema.properties.mimeType.description;
check('after: the description says omitting mimeType keeps the type', d.includes('Omit mimeType to keep the MIME type the file has now'));
check('after: the description says a given mimeType becomes the type, so a different one changes it', d.includes("a given mimeType becomes the file's MIME type, so a different one changes it"));
check('after: the description sends other metadata changes to update_file', d.endsWith('Other metadata changes are update_file.'));
check('before: the description said none of the three', !/mimeType/.test(wire.before.tool.description) && wire.before.tool.description.endsWith('Metadata changes are update_file.'));
check('after: the mimeType field says omitted keeps and given becomes', f.includes('When omitted, the file keeps the MIME type it has now') && f.includes("When given, it becomes the file's MIME type, so a type that differs from the current one changes it"));
check('before: the mimeType field said only what the default is', wire.before.tool.inputSchema.properties.mimeType.description.includes('Defaults to the MIME type the file has now') && !/becomes/.test(wire.before.tool.inputSchema.properties.mimeType.description));
const others = (tools) => JSON.stringify(tools.filter((t) => t.name !== 'update_file_from_path'));
check('every other tool is listed byte for byte the same in both builds', others(wire.before.tools) === others(wire.after.tools), `${wire.after.tools.length - 1} tools`);
const strip = (tool) => JSON.stringify({ ...tool, description: '', inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, mimeType: { ...tool.inputSchema.properties.mimeType, description: '' } } } });
check('update_file_from_path differs on the wire in those two texts only (annotations, source, pattern, required keys, output schema the same)', strip(wire.before.tool) === strip(wire.after.tool));
const capabilities = await readFile(path.join(head, 'src/drive/CAPABILITIES.md'), 'utf8');
check('src/drive/CAPABILITIES.md at the head carries the served description word for word', capabilities.includes(`| ${d} |`));

say('', '## 5. tools/call update_file_from_path on the head build: refused by the input schema, before any handler or request');
for (const mimeType of [VALUES[0][0], ...MIXED]) {
  const result = await wire.after.client.callTool({ name: 'update_file_from_path', arguments: { fileId: 'F1', path: local, mimeType } });
  const text = (result.content ?? []).map((c) => c.text).join('\n');
  say(`> update_file_from_path ${JSON.stringify({ fileId: 'F1', path: '<local file>', mimeType })}`, `< ${result.isError ? 'isError' : 'ok'}: ${text.replaceAll('\n', ' | ')}`);
  check(`${mimeType} is refused as invalid arguments`, result.isError === true && /Invalid arguments for update_file_from_path/.test(text) && WORKSPACE.test(text));
}
const meta = await wire.after.client.callTool({ name: 'update_file', arguments: { fileId: 'F1', mimeType: 'text/csv' } });
const metaText = (meta.content ?? []).map((c) => c.text).join('\n');
say('> update_file {"fileId":"F1","mimeType":"text/csv"}', `< ${meta.isError ? 'isError' : 'ok'}: ${metaText.replaceAll('\n', ' | ')}`);
check('update_file does not take a MIME type: the key is refused by its schema', meta.isError === true && /Invalid arguments for update_file/.test(metaText) && /mimeType/.test(metaText));

await wire.before.client.close();
await wire.after.client.close();
await rm(work, { recursive: true, force: true });
say('', failures.length ? `## verdict FAIL: ${failures.length} check(s) failed: ${failures.join('; ')}` : '## verdict PASS: every check passed');
process.exit(failures.length ? 1 : 0);
