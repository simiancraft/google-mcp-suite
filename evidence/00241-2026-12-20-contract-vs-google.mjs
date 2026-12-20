// Read-only comparison of three definitions for each of insert_dimension and copy_sheet_to_another_spreadsheet:
//   1. what this server emits in tools/list (the built stdio bin, captured by served-surface.mjs),
//   2. what Google's Sheets MCP server sends in tools/list (fetched with no credentials), and
//   3. the tool's reference page (the .md.txt form, fetched with accept-language: en).
// Every difference is printed, including the ones this server makes on purpose.
// Run: node contract-vs-google.mjs <head-tools-list.json> <google served tools/list json> <dir holding page-<name>.md.txt>
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const [emittedPath, servedPath, pagesDir] = process.argv.slice(2);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const emittedFile = JSON.parse(readFileSync(emittedPath, 'utf8'));
const servedRaw = readFileSync(servedPath, 'utf8');
const served = JSON.parse(servedRaw).result.tools;
const emitted = emittedFile.tools;
const j = (v) => JSON.stringify(v);
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
};
const note = (text) => console.log(`NOTE  ${text}`);
const NAMES = ['insert_dimension', 'copy_sheet_to_another_spreadsheet'];
const HINTS = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'];
// Google's field text as this suite transcribes it: no leading "Required. " marker.
const plain = (text) => text.replace(/^(Required|Optional)\. /, '');
const words = (text) => text.replace(/[<>]/g, '').split(/\s+/).filter(Boolean).join(' ');
const without = (object, ...keys) => Object.fromEntries(Object.entries(object).filter(([k]) => !keys.includes(k)));

console.log('# insert_dimension and copy_sheet_to_another_spreadsheet: emitted by this server, served by Google, and published on the reference pages');
console.log(`captured: ${new Date().toISOString()}`);
console.log(`emitted: tools/list of node dist/sheets/index.js at ${emittedFile.commit}`);
console.log(`served: POST https://sheetsmcp.googleapis.com/mcp/v1 tools/list, no credentials; body sha256 ${sha256(servedRaw)}`);
console.log(`Google serves ${served.length} tools: ${j(served.map((t) => t.name))}`);
const mcpSourced = emitted.filter((t) => t._meta?.['com.simiancraft.google-mcp/source']?.includes('/reference/mcp/tools_list/')).map((t) => t.name);
console.log(`emitted entries whose source is a tools_list page: ${j(mcpSourced)}`);
check('each is a name Google serves, in the order Google lists them', j(served.map((t) => t.name).filter((n) => mcpSourced.includes(n))) === j(mcpSourced));
note(`Google's names this server does not yet take from a tools_list page: ${j(served.map((t) => t.name).filter((n) => !mcpSourced.includes(n)))}`);

for (const name of NAMES) {
  console.log(`\n## ${name}`);
  const e = emitted.find((t) => t.name === name);
  const g = served.find((t) => t.name === name);
  const page = readFileSync(`${pagesDir}/page-${name}.md.txt`, 'utf8');
  console.log(`reference page: ${page.length} characters, sha256 ${sha256(page)}`);

  console.log('### provenance');
  const source = e._meta['com.simiancraft.google-mcp/source'];
  check(`_meta source is the tool's reference page`, source === `https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/${name}`, source);
  check('the page is the page of this tool', page.includes(`## Tool: \`${name}\``));

  console.log('### description');
  if (e.description === g.description) check('emitted description equals the served description exactly', true);
  else {
    check('emitted description equals the served description once the one trailing newline Google sends is dropped', e.description === g.description.replace(/\n$/, '') && g.description.endsWith('\n') && !g.description.endsWith('\n\n'));
    note(`not byte-identical: Google's description ends with "\\n" (${g.description.length} characters), the emitted one does not (${e.description.length} characters)`);
  }
  const start = page.indexOf(`## Tool: \`${name}\``) + `## Tool: \`${name}\``.length;
  const end = page.indexOf('The following code sample');
  check('emitted description equals the page text word for word (whitespace and the page\'s <> around the link aside)', words(page.slice(start, end)) === words(e.description));

  console.log('### hints');
  check('the four emitted hints equal the four served hints', HINTS.every((h) => e.annotations[h] === g.annotations[h]), j(e.annotations));
  const line = page.split('\n').find((l) => l.startsWith('Destructive Hint:'));
  const yes = (label) => new RegExp(`${label} Hint: ✅`).test(line);
  check('the four emitted hints equal the page\'s Tool Annotations line', e.annotations.destructiveHint === yes('Destructive') && e.annotations.idempotentHint === yes('Idempotent') && e.annotations.readOnlyHint === yes('Read Only') && e.annotations.openWorldHint === yes('Open World'), line);
  note(`Google also serves annotations.title ${j(g.annotations.title)}; this server emits no title on any operation`);

  console.log('### input');
  const ep = e.inputSchema.properties;
  const gp = g.inputSchema.properties;
  check('same input property names', j(Object.keys(ep).sort()) === j(Object.keys(gp).sort()), j(Object.keys(ep)));
  check('same required list, in the same order', j(e.inputSchema.required) === j(g.inputSchema.required), j(e.inputSchema.required));
  check('same type for each input property', Object.keys(gp).every((k) => ep[k].type === gp[k].type), j(Object.fromEntries(Object.keys(gp).map((k) => [k, ep[k].type]))));
  const representation = page.match(/### \w+Request\n\n\| JSON representation \|\n\|---\|\n\| ``` (\{.*?\}) ``` \|/s)?.[1];
  note(`the page's request JSON representation: ${representation}`);
  check('the page\'s request representation names the same fields in the emitted order', j([...(representation ?? '').matchAll(/"(\w+)":/g)].map((m) => m[1])) === j(Object.keys(ep)));
  note(`emitted input additionalProperties: ${j(e.inputSchema.additionalProperties)}; served: ${j(g.inputSchema.additionalProperties)} (absent). An unknown argument is refused here by name.`);
  for (const k of Object.keys(gp)) {
    const want = plain(gp[k].description);
    if (ep[k].description === want) check(`${k}: emitted field text equals the served text (Required marker aside)`, true);
    else if (ep[k].description.startsWith(`${want.replace(/\.$/, '')}`)) {
      check(`${k}: emitted field text starts with the served text (Required marker aside)`, true);
      note(`${k}: served text ${j(want)}; this server's text continues: ${j(ep[k].description.slice(want.replace(/\.$/, '').length))}`);
    } else check(`${k}: emitted field text equals the served text`, false, `${j(ep[k].description)} against ${j(want)}`);
    check(`${k}: the page carries the served field text`, words(page).includes(words(gp[k].description)));
    const extraEmitted = without(ep[k], 'description', 'type');
    const extraServed = without(gp[k], 'description', 'type');
    if (j(extraEmitted) !== j(extraServed)) note(`${k}: other schema members, emitted ${j(extraEmitted)}; served ${j(extraServed)}`);
  }
  if (name === 'insert_dimension') {
    check('the emitted dimension enum is the served enum without DIMENSION_UNSPECIFIED', j([...ep.dimension.enum].sort()) === j(gp.dimension.enum.filter((v) => v !== 'DIMENSION_UNSPECIFIED').sort()), `${j(ep.dimension.enum)} against ${j(gp.dimension.enum)}`);
    check('the page marks DIMENSION_UNSPECIFIED "The default value, do not use."', words(page).includes('`DIMENSION_UNSPECIFIED` | The default value, do not use.'));
    check('the page states the inheritFromBefore rule (start index greater than 0) in words', page.includes('in which case the start index must be greater than 0'));
    check('neither the served schema nor the page states a minimum for the indexes or that endIndex must exceed startIndex', gp.startIndex.minimum === undefined && gp.endIndex.minimum === undefined && !/greater than startIndex|must be greater than the start/i.test(page));
  }

  console.log('### output');
  const eo = e.outputSchema;
  const go = g.outputSchema;
  check('same output property names', j(Object.keys(eo.properties).sort()) === j(Object.keys(go.properties).sort()), j(Object.keys(eo.properties)));
  check('neither side requires an output member', eo.required === undefined && go.required === undefined);
  check('same type for each output property', Object.keys(go.properties).every((k) => eo.properties[k].type === go.properties[k].type));
  const ours = eo.properties.content.description;
  const theirs = go.properties.content.description;
  note(`content: emitted ${j(ours)}`);
  note(`content: served  ${j(theirs)}`);
  const link = theirs.match(/\]\(([^)]+)\)/)[1];
  check('the emitted content text cites the same REST link as the served text', ours.includes(link), link);
  check('the served text ends ", plus a `status` field." and the emitted text does not mention status', theirs.endsWith(', plus a `status` field.') && !/status/.test(ours));
  check('the page carries the served content text (its link in the .md.txt form)', words(page).includes(words(theirs.replace(/\]\(([^)#]+)(#[^)]*)?\)/, (_m, url, hash) => `](${url}.md.txt${hash ?? ''})`))));
  check('content is an open object on both sides', eo.properties.content.type === 'object' && j(eo.properties.content.additionalProperties) === '{}' && typeof go.properties.content.additionalProperties === 'object');
  note(`emitted output additionalProperties: ${j(eo.additionalProperties)}; served: ${j(go.additionalProperties)} (absent)`);
}
console.log(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
