// Recomputes the Docs batchUpdate request inventory from four independent sources and
// compares them with the text of src/docs/COVERAGE.md.
//
// Usage (from the repository root, after `bun install --frozen-lockfile`):
//   curl -sS -o /tmp/discovery.json 'https://docs.googleapis.com/$discovery/rest?version=v1'
//   bun run reconcile.ts "$PWD" /tmp/discovery.json
//
// Sources:
//   1. the Discovery document's schemas.Request.properties (the union);
//   2. the Schema$Request interface in @googleapis/docs (the typed union the code compiles against);
//   3. the runtime registry export of src/docs/methods/registry.ts (what ships);
//   4. the syntax tree (oxc-parser, already a dependency of the lockfile) of each
//      methods/<name>/handler.ts: the property names of the object literal passed as the request
//      to applyUpdate (what each method sends).
// It reads only; it writes nothing and calls no Google API beyond the file handed to it.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const [root, discoveryPath] = process.argv.slice(2);
if (!root || !discoveryPath) throw new Error('usage: reconcile.ts <repo-root> <discovery.json>');
const require = createRequire(join(root, 'package.json'));
const { parseSync } = require('oxc-parser') as {
  parseSync: (file: string, source: string) => { program: Node; errors: unknown[] };
};
type Node = { type: string; [key: string]: unknown };

let failures = 0;
const check = (label: string, ok: boolean, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  [${detail}]` : ''}`);
};
const sorted = (xs: Iterable<string>) => [...xs].sort();
const minus = (a: Iterable<string>, b: Iterable<string>) => {
  const drop = new Set(b);
  return sorted([...a].filter((x) => !drop.has(x)));
};
const snake = (camel: string) => camel.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const parse = (file: string): Node => {
  const { program, errors } = parseSync(file, readFileSync(file, 'utf8'));
  if (errors.length > 0) throw new Error(`${file} did not parse`);
  return program;
};
const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as Node).type === 'string';
/** Visit every syntax node under `node`, depth first. */
const visit = (node: Node, see: (node: Node) => void) => {
  see(node);
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) if (isNode(child)) visit(child, see);
  }
};
const identifier = (node: unknown) =>
  isNode(node) && node.type === 'Identifier' ? (node.name as string) : undefined;

const FIVE = [
  'insertComment',
  'addCommentReply',
  'updateCommentPost',
  'deleteCommentReply',
  'deleteComment',
];

console.log(`head            ${execFileSync('git', ['-C', root, 'rev-parse', 'HEAD']).toString().trim()}`);

// 1. Discovery
const discoveryBytes = readFileSync(discoveryPath);
const discovery = JSON.parse(discoveryBytes.toString('utf8'));
const discoveryKeys = sorted(Object.keys(discovery.schemas.Request.properties));
console.log(`discovery       revision ${discovery.revision}, sha256 ${createHash('sha256').update(discoveryBytes).digest('hex')}`);
console.log(`discovery       schemas.Request.properties: ${discoveryKeys.length} keys`);

// 2. @googleapis/docs types
const pkg = JSON.parse(readFileSync(join(root, 'node_modules/@googleapis/docs/package.json'), 'utf8'));
const typesFile = join(root, 'node_modules/@googleapis/docs/build/v1.d.ts');
const typeKeys: string[] = [];
visit(parse(typesFile), (node) => {
  if (node.type !== 'TSInterfaceDeclaration' || identifier(node.id) !== 'Schema$Request') return;
  for (const member of (node.body as Node).body as Node[]) {
    typeKeys.push(identifier(member.key) ?? `<${member.type}>`);
  }
});
console.log(`types           @googleapis/docs ${pkg.version} Schema$Request: ${typeKeys.length} keys`);

// 3. runtime registry
const { methods } = await import(join(root, 'src/docs/methods/registry.ts'));
const registered = Object.keys(methods);
const methodsDir = join(root, 'src/docs/methods');
const folders = readdirSync(methodsDir).filter((name) => statSync(join(methodsDir, name)).isDirectory());
console.log(`registry        ${registered.length} registered methods; ${folders.length} method folders`);

// 4. what each handler sends
const sends = new Map<string, string[]>();
for (const name of folders) {
  const keys: string[] = [];
  visit(parse(join(methodsDir, name, 'handler.ts')), (node) => {
    if (node.type !== 'CallExpression' || identifier(node.callee) !== 'applyUpdate') return;
    const request = (node.arguments as Node[])[2];
    if (request?.type !== 'ObjectExpression') {
      keys.push('<request is not an object literal>');
      return;
    }
    for (const prop of request.properties as Node[]) {
      keys.push((prop.type === 'Property' && identifier(prop.key)) || `<${prop.type}>`);
    }
  });
  sends.set(name, keys);
}
const batchMethods = sorted([...sends].filter(([, keys]) => keys.length > 0).map(([name]) => name));
const nonBatchMethods = sorted([...sends].filter(([, keys]) => keys.length === 0).map(([name]) => name));
const shippedKeys = sorted([...sends.values()].flat());

console.log('\n== The union ==');
check('Discovery Request has 53 request types', discoveryKeys.length === 53, `${discoveryKeys.length}`);
check('Discovery revision is 20261217, as COVERAGE.md states', discovery.revision === '20261217', discovery.revision);
check(
  'Discovery keys equal the Schema$Request keys the code compiles against',
  JSON.stringify(discoveryKeys) === JSON.stringify(sorted(typeKeys)),
  `only in Discovery: ${minus(discoveryKeys, typeKeys).join(',') || 'none'}; only in types: ${minus(typeKeys, discoveryKeys).join(',') || 'none'}`,
);

console.log('\n== What ships ==');
check('registry has 57 methods', registered.length === 57, `${registered.length}`);
check(
  'registered names equal the method folders',
  JSON.stringify(sorted(registered)) === JSON.stringify(sorted(folders)),
);
check(
  'every batch method sends exactly one request key through applyUpdate',
  batchMethods.every((name) => sends.get(name)?.length === 1),
  sorted(batchMethods.filter((name) => sends.get(name)?.length !== 1)).join(',') || 'no exceptions',
);
check('53 methods send a batchUpdate request', batchMethods.length === 53, `${batchMethods.length}`);
check(
  'the methods that never call applyUpdate are exactly the four documents methods',
  JSON.stringify(nonBatchMethods) ===
    JSON.stringify(['create_document', 'get_document', 'get_document_comments', 'get_document_suggestions']),
  nonBatchMethods.join(','),
);
check(
  'the four non-batch handlers do not call documents.batchUpdate directly',
  nonBatchMethods.every((name) => !readFileSync(join(methodsDir, name, 'handler.ts'), 'utf8').includes('batchUpdate')),
);
check(
  'no request key is sent by two methods',
  new Set(shippedKeys).size === shippedKeys.length,
  `${shippedKeys.length} sent, ${new Set(shippedKeys).size} distinct`,
);
check(
  'each method is named for its request in snake_case',
  batchMethods.every((name) => snake(sends.get(name)?.[0] ?? '') === name),
  batchMethods.filter((name) => snake(sends.get(name)?.[0] ?? '') !== name).join(',') || 'no exceptions',
);

console.log('\n== Residual ==');
const remaining = minus(discoveryKeys, shippedKeys);
const unknown = minus(shippedKeys, discoveryKeys);
check('Discovery request types not shipped: none', remaining.length === 0, remaining.join(',') || 'empty');
check('shipped request keys absent from Discovery: none', unknown.length === 0, unknown.join(',') || 'empty');

console.log('\n== The five comment requests ==');
for (const key of FIVE) {
  const senders = [...sends].filter(([, keys]) => keys.includes(key)).map(([name]) => name);
  check(
    `${key}: in Discovery, in the types, and sent by exactly one registered method`,
    discoveryKeys.includes(key) && typeKeys.includes(key) && senders.length === 1 && registered.includes(senders[0] ?? ''),
    `sent by ${senders.join(',') || 'nothing'}`,
  );
}

console.log('\n== src/docs/COVERAGE.md ==');
const coverage = readFileSync(join(root, 'src/docs/COVERAGE.md'), 'utf8');
const tableRows = coverage.split('\n').filter((line) => /^\| documents/.test(line));
const listed: string[] = [];
const listedBatch: string[] = [];
const requestNamesInTable: string[] = [];
for (const row of tableRows) {
  const [, resource = '', implemented = ''] = row.split('|');
  for (const [, name = ''] of implemented.matchAll(/`([a-zA-Z_]+)`/g)) {
    if (/[A-Z]/.test(name)) requestNamesInTable.push(name);
    else {
      listed.push(name);
      if (resource.includes('batchUpdate')) listedBatch.push(name);
    }
  }
}
check('the method table lists 57 methods', listed.length === 57, `${listed.length}`);
check('no method is listed twice', new Set(listed).size === listed.length);
check(
  'the listed methods equal the registry',
  JSON.stringify(sorted(listed)) === JSON.stringify(sorted(registered)),
  `only in table: ${minus(listed, registered).join(',') || 'none'}; only in registry: ${minus(registered, listed).join(',') || 'none'}`,
);
check(
  'the 53 methods under documents.batchUpdate rows equal the 53 that send a request',
  JSON.stringify(sorted(listedBatch)) === JSON.stringify(batchMethods),
  `${listedBatch.length}`,
);
for (const key of FIVE) {
  const count = requestNamesInTable.filter((name) => name === key).length;
  check(`${key} appears exactly once in the method table`, count === 1, `${count}`);
}
check(
  'every request name the table spells out is the one its method sends',
  tableRows.every((row) =>
    [...row.matchAll(/`([a-z_]+)` \(`([a-zA-Z]+)`\)/g)].every(([, method = '', key = '']) => sends.get(method)?.[0] === key),
  ),
);
const heading = coverage.match(/^## Methods: REST reference \(`methods\/`, (\d+)\)/m);
check('the section heading counts 57 methods', heading?.[1] === '57', heading?.[1] ?? 'missing');
const paragraph = coverage
  .split('\n\n')
  .find((block) => block.startsWith('The Discovery `Request` schema'))
  ?.replace(/\n/g, ' ');
check('the reconciliation paragraph is present', paragraph !== undefined);
console.log(`\nparagraph under proof:\n  ${paragraph}`);

console.log('\n== Inventory (request type -> method) ==');
for (const key of discoveryKeys) {
  const sender = [...sends].find(([, keys]) => keys.includes(key))?.[0] ?? 'NOT SHIPPED';
  console.log(`  ${key.padEnd(34)} ${sender}${FIVE.includes(key) ? '   <- comment request' : ''}`);
}
for (const name of nonBatchMethods) console.log(`  ${'(no batchUpdate request)'.padEnd(34)} ${name}`);

console.log(`\n${failures === 0 ? 'ALL CHECKS PASS' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
