// What the change adds to the wire, and what it leaves alone: tools/list and the served instructions
// of every service, from the build of the base (main) and the build of the head, over stdio MCP.
// No Google request is made: the script only initializes each server and lists its tools.
// Usage: node tools-list-before-after.mjs <checkout built at the base> <checkout built at the head>
import { execFileSync } from 'node:child_process';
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
  const client = new Client({ name: 'issue-425-tools-list-before-after', version: '0' });
  await client.connect(transport);
  const { tools } = await client.listTools();
  const instructions = client.getInstructions() ?? '';
  await client.close();
  return { tools: new Map(tools.map((t) => [t.name, JSON.stringify(t)])), instructions };
}

console.log(`# tools/list and served instructions, base against head, ${new Date().toISOString()}`);
console.log(`base: ${rev(base)} (main)`);
console.log(`head: ${rev(head)}`);
console.log(`node ${process.version}; each server is the build's dist/<service>/index.js over stdio`);

for (const service of ['gmail', 'calendar', 'sheets', 'docs', 'drive']) {
  console.log(`\n## ${service}`);
  const before = await surface(base, service);
  const after = await surface(head, service);
  const added = [...after.tools.keys()].filter((n) => !before.tools.has(n));
  const removed = [...before.tools.keys()].filter((n) => !after.tools.has(n));
  const changed = [...after.tools.keys()].filter((n) => before.tools.has(n) && before.tools.get(n) !== after.tools.get(n));
  console.log(`tools: base ${before.tools.size}, head ${after.tools.size}; added [${added.join(', ')}]; removed [${removed.join(', ')}]; changed [${changed.join(', ')}]`);
  if (service === 'drive') {
    check('drive: 53 tools at the base, 54 at the head', before.tools.size === 53 && after.tools.size === 54, `${before.tools.size} -> ${after.tools.size}`);
    check('drive: the one tool added is update_file_from_path', added.length === 1 && added[0] === 'update_file_from_path');
    check('drive: no tool is removed', removed.length === 0);
    check('drive: the other 53 tools are byte for byte the same (name, description, input and output schema, annotations, _meta)', changed.length === 0);
    for (const name of ['upload_file_revision', 'update_file', 'create_file_from_path', 'create_file', 'read_file_content', 'download_file_content']) {
      check(`drive: ${name} is served unchanged`, before.tools.get(name) !== undefined && before.tools.get(name) === after.tools.get(name));
    }
    const sentence = "update_file_from_path replaces an existing blob's content the same way. ";
    check('drive: the served instructions differ by exactly one added sentence', after.instructions.replace(sentence, '') === before.instructions && after.instructions.includes(sentence));
    console.log(`  the added sentence: ${sentence.trim()}`);
    console.log(`  update_file_from_path as served: ${after.tools.get('update_file_from_path')}`);
  } else {
    check(`${service}: tools/list is byte for byte the same at the base and at the head`, added.length === 0 && removed.length === 0 && changed.length === 0, `${after.tools.size} tools`);
    check(`${service}: the served instructions are the same`, before.instructions === after.instructions);
  }
}

// The one message an existing operation words differently: upload_file_revision's over-cap refusal,
// from each build's handler called directly with a stub Drive client (no network), and the shared
// cap helper called as a caller that names neither a deferral nor an alternative does.
console.log('\n## upload_file_revision over the inline cap, and the shared cap helper, base against head');
const CAP = 25 * 1024 * 1024;
const refusal = {};
const plain = {};
for (const [label, dir] of [['base', base], ['head', head]]) {
  const { handler } = await import(path.join(dir, 'dist/drive/tools/upload_file_revision/handler.js'));
  const { assertWithinCap } = await import(path.join(dir, 'dist/lib/limits.js'));
  let calls = 0;
  const drive = { files: { get: async () => ((calls += 1), { data: {} }), update: async () => ((calls += 1), { data: {} }) }, revisions: { get: async () => ((calls += 1), { data: {} }) } };
  refusal[label] = await handler(drive, { fileId: 'F1', contentMimeType: 'application/octet-stream', base64Content: Buffer.alloc(CAP + 1).toString('base64') }).then(() => 'NOT REFUSED', (e) => e.message);
  console.log(`${label}: handler(base64Content of ${CAP + 1} bytes) -> ${refusal[label]}   (${calls} Drive calls)`);
  check(`${label}: refused before any Drive call`, refusal[label] !== 'NOT REFUSED' && calls === 0);
  try {
    assertWithinCap(CAP + 1, { limit: CAP, subject: 'Attachment', action: 'attachment downloads' });
    plain[label] = 'NOT REFUSED';
  } catch (error) {
    plain[label] = error.message;
  }
  console.log(`${label}: assertWithinCap with neither deferral nor alternative -> ${plain[label]}`);
}
check('base: the refusal cites the #38 deferral', refusal.base === `Revision content is ${CAP + 1} bytes; this server caps revision uploads at ${CAP} bytes (25 MiB). Larger transfers are deferred to https://github.com/simiancraft/google-mcp-suite/issues/38.`);
check('head: the refusal names update_file_from_path, and no longer cites #38', refusal.head === `Revision content is ${CAP + 1} bytes; this server caps revision uploads at ${CAP} bytes (25 MiB). For larger transfers, use update_file_from_path.`);
check('a caller that names neither gets the same message from both builds', plain.base === plain.head && plain.base !== 'NOT REFUSED');

console.log(`\n## ${failures.length === 0 ? `verdict PASS: ${passed} checks, 0 failed` : `verdict FAIL: ${passed} checks passed, ${failures.length} failed`}`);
for (const failure of failures) console.log(`  failed: ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
