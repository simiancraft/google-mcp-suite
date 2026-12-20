// Read-only: the generated Sheets CAPABILITIES.md as Markdown source and as GitHub renders it.
// The rendered HTML comes from GitHub's Markdown API:
//   jq -n --rawfile text src/sheets/CAPABILITIES.md '{text: $text, mode: "gfm"}' | gh api markdown --input - > rendered.html
// Run: bun run capability-table.ts <CAPABILITIES.md> <rendered.html> <tools/list .json written by served-surface.mjs>
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const [mdPath, htmlPath, listPath] = process.argv.slice(2);
if (!mdPath || !htmlPath || !listPath) throw new Error('usage: <md> <html> <tools-list.json>');
const sha256 = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
let failures = 0;
const check = (label: string, ok: boolean, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
};
const md = readFileSync(mdPath, 'utf8');
const html = readFileSync(htmlPath, 'utf8');
const tools = JSON.parse(readFileSync(listPath, 'utf8')).tools as { name: string; description: string }[];
console.log(`CAPABILITIES.md: ${Buffer.byteLength(md)} bytes, sha256 ${sha256(md)}`);
console.log(`rendered HTML: ${Buffer.byteLength(html)} bytes, sha256 ${sha256(html)}`);

console.log('\n## A. The Markdown source');
const lines = md.replace(/\n$/, '').split('\n');
const divider = lines.indexOf('| --- | --- | --- |');
const rows = lines.slice(divider + 1);
console.log(`lines: ${lines.length}; table header at line ${divider}, divider at line ${divider + 1}; lines after the divider: ${rows.length}`);
check('every line after the divider begins a table row', rows.every((line) => line.startsWith('| [`')));
// Split a row on pipes that are not escaped.
const cells = (row: string) => row.slice(2, -2).split(/(?<!\\) \| /);
check('every row has three cells when split on unescaped pipes', rows.every((row) => cells(row).length === 3));
check('one row per served operation, in served order', JSON.stringify(rows.map((row) => /^\| \[`(\w+)`\]/.exec(row)?.[1])) === JSON.stringify(tools.map((t) => t.name)), `(${rows.length} rows, ${tools.length} operations)`);
let lossy = 0;
for (const [index, row] of rows.entries()) {
  const back = (cells(row)[2] ?? '').replaceAll('\\|', '|').replaceAll('<br>', '\n');
  if (back !== tools[index]?.description) lossy++;
}
check('every description cell, with \\| read as | and <br> as a line break, equals the served description', lossy === 0, `(${lossy} differ)`);
const first = cells(rows[0] as string);
const wire = tools[0]?.description ?? '';
console.log(`first row: ${first[0]} | ${first[1]} | (${(first[2] ?? '').length} characters)`);
console.log(`first row cell: ${(first[2] ?? '').split('<br>').length - 1} <br>, ${(first[2] ?? '').split('\\|').length - 1} escaped pipes; served description: ${wire.split('\n').length - 1} line breaks, ${wire.split('|').length - 1} pipes, ${wire.length} characters`);
console.log(`rows other than the first that hold <br> or an escaped pipe: ${rows.slice(1).filter((row) => /<br>|\\\|/.test(row)).length}`);

console.log('\n## B. As GitHub renders it');
const tables = html.split('<table').length - 1;
const trs = [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, inner]) => inner ?? '');
const body = trs.slice(1);
const tds = (tr: string) => [...tr.matchAll(/<td>([\s\S]*?)<\/td>/g)].map(([, inner]) => inner ?? '');
console.log(`tables: ${tables}; rows: ${trs.length} (1 header, ${body.length} body)`);
check('one table', tables === 1);
check('one body row per served operation', body.length === tools.length);
check('every body row has three cells', body.every((tr) => tds(tr).length === 3));
const decode = (text: string) => text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (cell: string) => decode(cell.replace(/<br>/g, '\n').replace(/<[^>]+>/g, ''));
const names = body.map((tr) => text(tds(tr)[0] ?? '').replace(' ⚠️', '').trim());
check('the first cells are the served names, in order', JSON.stringify(names) === JSON.stringify(tools.map((t) => t.name)));
// GitHub turns a backtick span into a code element; compare the visible text with the served
// description after dropping its backticks.
let differ = 0;
for (const [index, tr] of body.entries()) {
  if (text(tds(tr)[2] ?? '') !== (tools[index]?.description ?? '').replaceAll('`', '')) differ++;
}
check('every rendered description cell has the served description\'s text (backticks aside), with <br> at each line break', differ === 0, `(${differ} differ)`);
const cell = tds(body[0] ?? '')[2] ?? '';
console.log(`first row, description cell: ${cell.length} characters of HTML, ${cell.split('<br>').length - 1} <br>, ${cell.split('<code').length - 1} code elements, ${cell.split('<a ').length - 1} links, ${cell.split('<ul').length - 1} lists, ${cell.split('<li').length - 1} list items`);
console.log(`literal backslashes left in the rendered cell: ${cell.split('\\').length - 1}`);
const pieces = cell.split('<br>');
console.log(`pieces that begin with "- " (a kind): ${pieces.filter((p) => p.startsWith('- ')).length}; with two spaces then "- " (a field): ${pieces.filter((p) => /^ {2}- /.test(p)).length}; with four spaces then "- " (a nested field): ${pieces.filter((p) => /^ {4}- /.test(p)).length}; "  Schema:": ${pieces.filter((p) => p === '  Schema:').length}`);
console.log('The list markers and the leading spaces are text inside one cell, not HTML lists: a browser shows each piece on its own line and collapses the leading spaces, so a kind, its fields, and nested fields all start at the same left edge.');
console.log(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
