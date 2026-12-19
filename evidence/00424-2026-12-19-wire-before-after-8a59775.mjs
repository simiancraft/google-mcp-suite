// What the change adds to the wire, and what it leaves alone: tools/list and the served
// instructions of every service, from the build of the base (main) and the build of the head, over
// stdio MCP; then the over-cap refusals of the two inline read tools from each build's handler.
// No Google request is made: the servers are only initialized and listed, and the handlers are
// called with a stub Drive client.
// Usage: node wire-before-after.mjs <checkout built at the base> <checkout built at the head>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const [base, head] = process.argv.slice(2);
const sdk = path.join(head, 'node_modules/@modelcontextprotocol/sdk/dist/esm');
const { Client } = await import(path.join(sdk, 'client/index.js'));
const { StdioClientTransport } = await import(path.join(sdk, 'client/stdio.js'));
const rev = (dir) => execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD']).toString().trim();

const failures = [];
let passed = 0;
const check = (label, ok, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (ok) passed += 1;
  else failures.push(label);
};

async function surface(dir, service) {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [path.join(dir, `dist/${service}/index.js`)],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_ACCOUNT: 'agents' },
    stderr: 'inherit',
  });
  const client = new Client({ name: 'issue-424-wire-before-after', version: '0' });
  await client.connect(transport);
  const { tools } = await client.listTools();
  const instructions = client.getInstructions() ?? '';
  await client.close();
  return { tools: new Map(tools.map((t) => [t.name, JSON.stringify(t)])), instructions };
}

console.log(`# tools/list, served instructions, and the inline cap refusals, base against head, ${new Date().toISOString()}`);
console.log(`base: ${rev(base)} (main; the head contains it)`);
console.log(`head: ${rev(head)}`);
console.log(`node ${process.version}; each server is the build's dist/<service>/index.js over stdio`);

for (const service of ['gmail', 'calendar', 'sheets', 'docs', 'drive', 'chat', 'photos', 'slides', 'tasks']) {
  console.log(`\n## ${service}`);
  const before = await surface(base, service);
  const after = await surface(head, service);
  const added = [...after.tools.keys()].filter((n) => !before.tools.has(n));
  const removed = [...before.tools.keys()].filter((n) => !after.tools.has(n));
  const changed = [...after.tools.keys()].filter((n) => before.tools.has(n) && before.tools.get(n) !== after.tools.get(n));
  console.log(`tools: base ${before.tools.size}, head ${after.tools.size}; added [${added.join(', ')}]; removed [${removed.join(', ')}]; changed [${changed.join(', ')}]`);
  if (service === 'drive') {
    check('drive: 54 tools at the base, 56 at the head', before.tools.size === 54 && after.tools.size === 56, `${before.tools.size} -> ${after.tools.size}`);
    check('drive: the two tools added are download_file and get_operation', added.length === 2 && added.includes('download_file') && added.includes('get_operation'));
    check('drive: no tool is removed', removed.length === 0);
    check('drive: the other 54 tools are byte for byte the same (name, description, input and output schema, annotations, _meta)', changed.length === 0);
    for (const name of ['read_file_content', 'download_file_content', 'export_file', 'upload_file_revision', 'create_file_from_path', 'update_file_from_path', 'get_revision', 'list_revisions']) {
      check(`drive: ${name} is served unchanged`, before.tools.get(name) !== undefined && before.tools.get(name) === after.tools.get(name));
    }
    const inserted =
      'download_file starts a long-running download (Google Vids video, blobs over 25 MiB, and earlier revisions of Docs and Sheets) ' +
      'and returns an operation: when done is true the content is already written to savePath; when it is false nothing is written, ' +
      'so wait and call get_operation with the returned name until done is true or an error is reported. ';
    check('drive: the served instructions differ by one inserted passage and one word after it ("The savePath" became "A savePath")', after.instructions.includes(`${inserted}A savePath never reaches`) && after.instructions.replace(`${inserted}A savePath never reaches`, 'The savePath never reaches') === before.instructions);
    console.log(`  the inserted passage: ${inserted.trim()}`);
    console.log(`  download_file as served: ${after.tools.get('download_file')}`);
    console.log(`  get_operation as served: ${after.tools.get('get_operation')}`);
  } else {
    check(`${service}: tools/list is byte for byte the same at the base and at the head`, added.length === 0 && removed.length === 0 && changed.length === 0, `${after.tools.size} tools`);
    check(`${service}: the served instructions are the same`, before.instructions === after.instructions);
  }
}

// The messages two existing operations word differently: the over-cap refusals of
// read_file_content and download_file_content, at both places each handler checks (the size the
// metadata declares, and the bytes that arrive), from each build's handler with a stub Drive
// client. Then the boundary: exactly the cap is served by both builds.
console.log('\n## The inline read caps, base against head (built handlers, stub Drive client, no network)');
const CAP = 25 * 1024 * 1024;
const DEFERRAL = 'Larger transfers are deferred to https://github.com/simiancraft/google-mcp-suite/issues/38.';
const ALTERNATIVE = 'For larger transfers, use download_file.';
/** A Drive whose file declares `declared` bytes (or no size) and sends `actual` bytes. */
function stub(mimeType, declared, actual, calls) {
  const get = async (params) => {
    calls.push(params.alt === 'media' ? 'media' : 'metadata');
    if (params.alt === 'media') return { data: new ArrayBuffer(actual) };
    return { data: { id: 'F1', name: 'f', mimeType, ...(declared === undefined ? {} : { size: String(declared) }) } };
  };
  return { files: { get }, revisions: { get } };
}
const tools = [
  ['read_file_content', 'text/csv', 'content reads'],
  ['download_file_content', 'application/pdf', 'base64 downloads'],
];
for (const [tool, mimeType, action] of tools) {
  const messages = {};
  for (const [label, dir] of [['base', base], ['head', head]]) {
    const { handler } = await import(path.join(dir, `dist/drive/tools/${tool}/handler.js`));
    const attempt = async (declared, actual) => {
      const calls = [];
      const outcome = await handler(stub(mimeType, declared, actual, calls), { fileId: 'F1' }).then(() => 'SERVED', (e) => e.message);
      return { outcome, calls: calls.join('+') };
    };
    const declaredOver = await attempt(CAP + 1, 0);
    const arrivedOver = await attempt(undefined, CAP + 1);
    const atCap = await attempt(CAP, CAP);
    messages[label] = { declaredOver, arrivedOver, atCap };
    console.log(`${label} ${tool}: metadata declares ${CAP + 1} bytes -> ${declaredOver.outcome}   (Drive calls: ${declaredOver.calls})`);
    console.log(`${label} ${tool}: no declared size, ${CAP + 1} bytes arrive -> ${arrivedOver.outcome}   (Drive calls: ${arrivedOver.calls})`);
    console.log(`${label} ${tool}: exactly ${CAP} bytes declared and sent -> ${atCap.outcome}   (Drive calls: ${atCap.calls})`);
  }
  const stem = (subject) => `${subject} is ${CAP + 1} bytes; this server caps ${action} at ${CAP} bytes (25 MiB). `;
  check(`${tool}, base: both refusals cite the #38 deferral`, messages.base.declaredOver.outcome === stem('File') + DEFERRAL && messages.base.arrivedOver.outcome === stem('File content') + DEFERRAL);
  check(`${tool}, head: both refusals name download_file, with the same subject, action, and cap`, messages.head.declaredOver.outcome === stem('File') + ALTERNATIVE && messages.head.arrivedOver.outcome === stem('File content') + ALTERNATIVE);
  check(`${tool}: at both builds a declared size over the cap is refused after the metadata read alone, with no content request`, messages.base.declaredOver.calls === 'metadata' && messages.head.declaredOver.calls === 'metadata');
  check(`${tool}: at both builds exactly ${CAP} bytes is served; the cap did not move`, messages.base.atCap.outcome === 'SERVED' && messages.head.atCap.outcome === 'SERVED');
}

console.log('\n## Outside this change: upload_file_revision over its cap, and the shared cap helper');
const others = {};
for (const [label, dir] of [['base', base], ['head', head]]) {
  const { handler } = await import(path.join(dir, 'dist/drive/tools/upload_file_revision/handler.js'));
  const { assertWithinCap } = await import(path.join(dir, 'dist/lib/limits.js'));
  let calls = 0;
  const count = async () => ((calls += 1), { data: {} });
  const drive = { files: { get: count, update: count }, revisions: { get: count } };
  const upload = await handler(drive, { fileId: 'F1', contentMimeType: 'application/octet-stream', base64Content: Buffer.alloc(CAP + 1).toString('base64') }).then(() => 'NOT REFUSED', (e) => e.message);
  let plain = 'NOT REFUSED';
  try {
    assertWithinCap(CAP + 1, { limit: CAP, subject: 'Attachment', action: 'attachment downloads' });
  } catch (error) {
    plain = error.message;
  }
  others[label] = { upload, plain };
  console.log(`${label}: upload_file_revision with ${CAP + 1} bytes -> ${upload}   (${calls} Drive calls)`);
  console.log(`${label}: assertWithinCap with neither deferral nor alternative -> ${plain}`);
}
check('upload_file_revision refuses with the same words at both builds, naming update_file_from_path', others.base.upload === others.head.upload && others.head.upload.endsWith('For larger transfers, use update_file_from_path.'));
check('a caller that names neither sentence gets the same message from both builds', others.base.plain === others.head.plain && others.base.plain !== 'NOT REFUSED');
const limitsAt = (dir) => createHash('sha256').update(readFileSync(path.join(dir, 'dist/lib/limits.js'))).digest('hex');
console.log(`dist/lib/limits.js sha256: base ${limitsAt(base)}, head ${limitsAt(head)}`);
check('the built shared cap helper (dist/lib/limits.js) is byte for byte the same at both builds', limitsAt(base) === limitsAt(head));

console.log(`\n## ${failures.length === 0 ? `verdict PASS: ${passed} checks, 0 failed` : `verdict FAIL: ${passed} checks passed, ${failures.length} failed`}`);
for (const failure of failures) console.log(`  failed: ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
