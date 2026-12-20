// Read-only comparison of get_spreadsheet as the built Sheets server lists it (the tools/list
// entry written by served-surface.mjs at the commit under proof) with Google's two publications
// of the same tool: the reference page and Google's own served tools/list.
//
// Inputs, fetched without credentials:
//   curl -sS -L -H 'accept-language: en' -o page.md.txt \
//     https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/get_spreadsheet.md.txt
//   curl -sS -L -H 'accept-language: en' -o page.html \
//     https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/get_spreadsheet
//   curl -sS -X POST https://sheetsmcp.googleapis.com/mcp/v1 -H 'content-type: application/json' \
//     -H 'accept: application/json, text/event-stream' \
//     --data '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' -o served-sheets.json
// Run: node contract-vs-google.mjs <suite entry .json> <page.md.txt> <page.html> <served-sheets.json>
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [entryPath, mdPath, htmlPath, servedPath] = process.argv.slice(2);
if (!entryPath || !mdPath || !htmlPath || !servedPath) throw new Error('usage: <entry.json> <page.md.txt> <page.html> <served.json>');
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const squash = (text) => text.replace(/\s+/g, ' ').trim();
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
};
const show = (label, value) => console.log(`  ${label}: ${JSON.stringify(value)}`);

const entryBytes = readFileSync(entryPath);
const md = readFileSync(mdPath, 'utf8');
const html = readFileSync(htmlPath, 'utf8');
const servedBytes = readFileSync(servedPath);
const suite = JSON.parse(entryBytes.toString('utf8'));
const servedAll = JSON.parse(servedBytes.toString('utf8')).result.tools;
const served = servedAll.find((tool) => tool.name === 'get_spreadsheet');
console.log('# get_spreadsheet: the suite against the reference page and against the definition Google serves');
console.log(`captured: ${new Date().toISOString()}`);
console.log(`suite tools/list entry: ${entryBytes.length} bytes, sha256 ${sha256(entryBytes)}`);
console.log(`page (.md.txt): ${md.length} characters, sha256 ${sha256(md)}`);
console.log(`Google tools/list: ${servedBytes.length} bytes, sha256 ${sha256(servedBytes)}; ${servedAll.length} tools ${JSON.stringify(servedAll.map((t) => t.name))}`);

console.log('\n## A. Name and source');
const heading = /^## Tool: `([^`]+)`/m.exec(md)?.[1];
const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
const source = suite._meta?.['com.simiancraft.google-mcp/source'];
show('page heading', heading);
show('page canonical link', canonical);
show('suite name', suite.name);
show('suite _meta source', source);
show('Google served name', served.name);
check('the name is get_spreadsheet on the page, in the suite, and in the served definition', heading === 'get_spreadsheet' && suite.name === heading && served.name === heading);
check('the suite source is the page that was fetched', source === canonical && source === 'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/get_spreadsheet');

console.log('\n## B. Description');
// The page section between the tool heading and the curl sample. The Markdown export puts the
// REST link in angle brackets and flows the schema list into one paragraph.
const section = md.slice(md.indexOf('\n', md.indexOf('## Tool:')), md.indexOf('The following code sample'));
const pageText = squash(section.replace(/<(https?:[^>]+)>/g, '$1'));
show('suite', suite.description);
show('Google served', served.description);
show('page, whitespace collapsed', pageText);
console.log(`  suite: ${suite.description.length} characters, ${suite.description.split('\n').length} lines, sha256 ${sha256(suite.description)}`);
console.log(`  served: ${served.description.length} characters, sha256 ${sha256(served.description)}, ends with a newline: ${served.description.endsWith('\n')}`);
check('the suite description is the served description without its one trailing newline', `${suite.description}\n` === served.description);
check('the suite description carries the page\'s words, in order (whitespace collapsed on both)', squash(suite.description) === pageText);

console.log('\n## C. Input schema');
const sp = suite.inputSchema.properties;
const gp = served.inputSchema.properties;
const pageOrder = [...(/### GetContentRequest[\s\S]*?```([\s\S]*?)```/.exec(md)?.[1] ?? '').matchAll(/"(\w+)":/g)].map(([, key]) => key);
show('page field order (JSON representation)', pageOrder);
show('suite property order', Object.keys(sp));
show('Google served property order', Object.keys(gp));
check('the suite lists the page\'s five fields in the page\'s order', JSON.stringify(Object.keys(sp)) === JSON.stringify(pageOrder) && pageOrder.length === 5);
check('the suite and the served definition have the same property names', JSON.stringify(Object.keys(sp).sort()) === JSON.stringify(Object.keys(gp).sort()));
show('suite required', suite.inputSchema.required);
show('Google served required', served.inputSchema.required);
check('required is [spreadsheetId] on both', JSON.stringify(suite.inputSchema.required) === '["spreadsheetId"]' && JSON.stringify(served.inputSchema.required) === '["spreadsheetId"]');
// The page's Fields table: `name` or `name[]`, then the type, then the text.
const pageRows = new Map([...md.matchAll(/^\| `(\w+)(\[\])?` \| `(\w+)` (.*) \|$/gm)].map(([, key, list, type, text]) => [key, { list: Boolean(list), type, text: text.replace(/<(https?:[^>]+)>/g, '$1').replace(/\.md\.txt/g, '') }]));
for (const key of Object.keys(sp)) {
  const s = sp[key];
  const g = gp[key];
  const p = pageRows.get(key);
  const { description: sd, ...sShape } = s;
  const { description: gd, ...gShape } = g;
  const stripped = gd.replace(/^(Required|Optional)\. /, '');
  const pageShape = p.list ? { items: { type: p.type }, type: 'array' } : { type: p.type };
  const sortKeys = (o) => JSON.stringify(Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]])));
  console.log(`  ${key}`);
  console.log(`    type: suite ${sortKeys(sShape)}; served ${sortKeys(gShape)}; page ${sortKeys(pageShape)}`);
  console.log(`    suite text : ${JSON.stringify(sd)}`);
  console.log(`    served text: ${JSON.stringify(gd)}`);
  console.log(`    page text  : ${JSON.stringify(p.text)}`);
  check(`${key}: the same type in the suite, the served definition, and the page`, sortKeys(sShape) === sortKeys(gShape) && sortKeys(sShape) === sortKeys(pageShape));
  check(`${key}: the suite text is the served text without a leading "Required." or "Optional."`, sd === stripped, gd === stripped ? '(the served text has no marker)' : `(marker dropped: ${JSON.stringify(gd.slice(0, gd.length - stripped.length).trim())})`);
  check(`${key}: the served text is the page text`, gd === p.text);
}
const { properties: _sp, required: _sr, ...suiteInputRest } = suite.inputSchema;
const { properties: _gp, required: _gr, ...servedInputRest } = served.inputSchema;
show('other input schema members, suite', suiteInputRest);
show('other input schema members, Google served', servedInputRest);
console.log('  The suite adds additionalProperties false (its input is strict) and a $schema marker; Google serves neither.');

console.log('\n## D. Output schema');
show('suite', suite.outputSchema);
show('Google served', served.outputSchema);
const sc = suite.outputSchema.properties.content;
const gc = served.outputSchema.properties.content;
const pageContent = /^\| `content` \| ``object \(`Struct` format\)`` (.*) \|$/m.exec(md)?.[1].replace(/\.md\.txt/g, '');
show('page text for content', pageContent);
check('one output member, content, on both', JSON.stringify(Object.keys(suite.outputSchema.properties)) === '["content"]' && JSON.stringify(Object.keys(served.outputSchema.properties)) === '["content"]');
check('content is an object on both, with no listed properties on either (an open map)', sc.type === 'object' && gc.type === 'object' && !('properties' in sc) && !('properties' in gc) && typeof sc.additionalProperties === 'object' && typeof gc.additionalProperties === 'object');
check('neither output schema requires a member', !('required' in suite.outputSchema) && !('required' in served.outputSchema));
check('the content text is the same in the suite, the served definition, and the page', sc.description === gc.description && sc.description === pageContent);
console.log('  Differences: Google describes the map values ("Properties of the object."); the suite leaves them undescribed, names string keys (propertyNames), and closes the wrapper object (additionalProperties false).');

console.log('\n## E. Hints');
const line = /Destructive Hint: (\S+) \\\| Idempotent Hint: (\S+) \\\| Read Only Hint: (\S+) \\\| Open World Hint: (\S+)/.exec(md);
if (!line) throw new Error('Tool Annotations line not found on the page');
const mark = (value) => (value === '\u2705' ? true : value === '\u274c' ? false : undefined);
const pageHints = { readOnlyHint: mark(line[3]), destructiveHint: mark(line[1]), idempotentHint: mark(line[2]), openWorldHint: mark(line[4]) };
const { title, ...servedHints } = served.annotations;
show('page Tool Annotations line', line[0]);
show('page', pageHints);
show('suite', suite.annotations);
show('Google served', servedHints);
show('Google served title', title);
show('suite title', suite.annotations.title ?? '(none: the entry has no title member)');
const same = (a, b) => ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'].every((k) => a[k] === b[k] && typeof a[k] === 'boolean');
check('the four hints the suite serves equal the page\'s Tool Annotations', same(suite.annotations, pageHints));
check('the four hints the suite serves equal the ones Google serves', same(suite.annotations, servedHints));
check('the suite serves exactly four annotation members', Object.keys(suite.annotations).length === 4);
check('read-only true, destructive false, idempotent true, open-world true', suite.annotations.readOnlyHint === true && suite.annotations.destructiveHint === false && suite.annotations.idempotentHint === true && suite.annotations.openWorldHint === true);

console.log(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
