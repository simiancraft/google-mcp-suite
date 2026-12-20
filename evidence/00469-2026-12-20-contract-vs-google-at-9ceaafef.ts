// Read-only comparison of update_spreadsheet as the built Sheets server lists it (tools/list over
// stdio at the commit under proof) with Google's two publications of the same tool: the reference
// page and Google's served tools/list.
// The comparison is the one stored as 00468-2026-12-20-contract-vs-google-at-30837a2a.ts; what
// changed is where the suite's side comes from (the served tools/list entry, not an import of the
// definition), and section F, which reads the page's Tool Annotations line.
//
// Inputs, fetched without credentials:
//   curl -sS -L -H 'accept-language: en' -o page.html \
//     https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_spreadsheet
//   curl -sS -X POST https://sheetsmcp.googleapis.com/mcp/v1 -H 'content-type: application/json' \
//     -H 'accept: application/json, text/event-stream' \
//     --data '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' -o served-sheets.json
// The first argument is the update_spreadsheet entry of the suite's tools/list, as JSON
// (written by served-surface.mjs).
// Run: bun run contract-vs-google.ts <suite entry .json> <page.html> <served-sheets.json>
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [entryPath, pagePath, servedPath] = process.argv.slice(2);
if (!entryPath || !pagePath || !servedPath) throw new Error('usage: <entry.json> <page.html> <served.json>');
const sha256 = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
}

const entryBytes = readFileSync(entryPath);
const emitted = JSON.parse(entryBytes.toString('utf8')) as any;
const description: string = emitted.description;
console.log(`suite tools/list entry: ${entryBytes.length} bytes, sha256 ${sha256(entryBytes)}`);

const pageBytes = readFileSync(pagePath);
const servedBytes = readFileSync(servedPath);
const served = (JSON.parse(servedBytes.toString('utf8')).result.tools as any[]).find(
  (tool) => tool.name === 'update_spreadsheet',
);
console.log(`page input: ${pageBytes.length} bytes, sha256 ${sha256(pageBytes)}`);
console.log(`served tools/list: ${servedBytes.length} bytes, sha256 ${sha256(servedBytes)}`);

// ---------------------------------------------------------------------------------------------
console.log('\n## A. The description the suite serves');
console.log(`characters: ${description.length}`);
console.log(`lines: ${description.split('\n').length}`);
console.log(`sha256: ${sha256(description)}`);
console.log(`backticks: ${description.split('`').length - 1}`);

// ---------------------------------------------------------------------------------------------
// The page: the description is the section between the tool heading and the curl sample. It holds
// three paragraphs and one list whose items are flat except for five nested lists.
type Item = { depth: number; text: string };
function pageItems(html: string): { paragraphs: string[]; items: Item[]; tags: string[] } {
  const start = html.indexOf('<section id="GENERIC_1">');
  const end = html.indexOf('</section>', start);
  if (start < 0 || end < 0) throw new Error('description section not found');
  const section = html.slice(start + '<section id="GENERIC_1">'.length, end);
  const tags = [...new Set([...section.matchAll(/<\/?([a-zA-Z0-9-]+)/g)].map(([, tag]) => tag))].sort();
  const decode = (text: string) =>
    text
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  // Inline markup to text: a code element becomes a backtick span, a link becomes its text.
  const inline = (fragment: string) =>
    decode(
      fragment
        .replace(/<code[^>]*>/g, '`')
        .replace(/<\/code>/g, '`')
        .replace(/<a [^>]*>/g, '')
        .replace(/<\/a>/g, ''),
    );
  const paragraphs: string[] = [];
  const items: Item[] = [];
  let depth = 0;
  let open: Item | undefined;
  const flush = () => {
    if (open) items.push({ depth: open.depth, text: squash(inline(open.text)) });
    open = undefined;
  };
  for (const token of section.split(/(<\/?(?:ul|li|p)>)/)) {
    if (token === '<ul>') {
      flush();
      depth++;
    } else if (token === '</ul>') {
      flush();
      depth--;
    } else if (token === '<li>') {
      flush();
      open = { depth, text: '' };
    } else if (token === '</li>') {
      flush();
    } else if (token === '<p>') {
      open = { depth: 0, text: '' };
    } else if (token === '</p>') {
      if (open) paragraphs.push(squash(inline(open.text)));
      open = undefined;
    } else if (open) {
      open.text += token;
    } else if (token.trim() !== '') {
      throw new Error(`text outside a paragraph or list item: ${token.slice(0, 80)}`);
    }
  }
  if (depth !== 0) throw new Error('unbalanced lists');
  return { paragraphs, items, tags };
}

// A Markdown description (the emitted one or the served one) reduced to the same shape. A kind's
// "Schema:" line is its own line in the Markdown and the tail of the kind's item on the page.
function markdownItems(text: string): { paragraphs: string[]; items: Item[]; indents: number[] } {
  const lines = text.replace(/\n$/, '').split('\n');
  const firstItem = lines.findIndex((line) => /^\s*- /.test(line));
  const paragraphs = lines
    .slice(0, firstItem)
    .join('\n')
    .split(/\n\n+/)
    .map(squash)
    .filter((paragraph) => paragraph !== '');
  const items: Item[] = [];
  const indents: number[] = [];
  for (const line of lines.slice(firstItem)) {
    const item = /^( *)- (.*)$/.exec(line);
    if (item) {
      items.push({ depth: (item[1] ?? '').length, text: squash(item[2] ?? '') });
      indents.push((item[1] ?? '').length);
    } else if (line === '  Schema:') {
      const kind = items.at(-1);
      if (!kind || kind.depth !== 0) throw new Error('a Schema line that does not follow a kind');
      kind.text += ' Schema:';
    } else {
      throw new Error(`a line that is neither an item nor a Schema line: ${JSON.stringify(line)}`);
    }
  }
  return { paragraphs, items, indents };
}

const page = pageItems(pageBytes.toString('utf8'));
const mine = markdownItems(description);
const theirs = markdownItems(served.description);

console.log('\n## B. The emitted description against the reference page, item by item');
console.log(`page section tags: ${page.tags.join(', ')}`);
console.log(`page: ${page.paragraphs.length} paragraphs, ${page.items.length} list items`);
console.log(`emitted: ${mine.paragraphs.length} paragraphs, ${mine.items.length} list items`);
check('paragraphs equal, in order', JSON.stringify(page.paragraphs) === JSON.stringify(mine.paragraphs));
check('same number of list items', page.items.length === mine.items.length);
let itemDifferences = 0;
for (let index = 0; index < Math.max(page.items.length, mine.items.length); index++) {
  const a = page.items[index]?.text;
  const b = mine.items[index]?.text;
  if (a !== b) {
    itemDifferences++;
    console.log(`  item ${index + 1} differs\n    page   : ${a}\n    emitted: ${b}`);
  }
}
check('every list item has the same text as the page, in the same position', itemDifferences === 0, `(${itemDifferences} differ)`);
const pageText = [...page.paragraphs, ...page.items.map((item) => item.text)].join('\n');
const mineText = [...mine.paragraphs, ...mine.items.map((item) => item.text)].join('\n');
console.log(`compared text: page ${pageText.length} characters, emitted ${mineText.length} characters`);
check('the two compared texts are identical', pageText === mineText, `sha256 ${sha256(pageText)} vs ${sha256(mineText)}`);

// Structure the page does carry: a kind's item ends "Schema:", and five items sit in nested lists.
const kindRows = mine.items.filter((item) => item.depth === 0);
check('emitted: every top-level item is a kind ending "Schema:"', kindRows.every((item) => item.text.endsWith(' Schema:')));
check('page: the items ending "Schema:" are exactly the emitted top-level items',
  JSON.stringify(page.items.map((item) => item.text.endsWith(' Schema:'))) === JSON.stringify(mine.items.map((item) => item.depth === 0)));
check('page: the items in nested lists are exactly the emitted items indented four spaces',
  JSON.stringify(page.items.map((item) => item.depth === 2)) === JSON.stringify(mine.items.map((item) => item.depth === 4)));
const kinds = kindRows.map((item) => /^`(\w+)`: /.exec(item.text)?.[1]);
console.log(`kinds: ${kinds.length} (${new Set(kinds).size} distinct); first ${kinds[0]}, last ${kinds.at(-1)}`);
console.log(`emitted indentation: ${[0, 2, 4].map((n) => `${mine.indents.filter((i) => i === n).length} items at ${n} spaces`).join(', ')}; page nesting: ${page.items.filter((i) => i.depth === 1).length} items at depth 1, ${page.items.filter((i) => i.depth === 2).length} at depth 2`);
console.log('Not decidable from the page: line breaks, list markers, and the two-space indentation of a kind\'s fields. The page lists a kind and its fields as siblings.');

// ---------------------------------------------------------------------------------------------
console.log('\n## C. The emitted description against the served description, line by line');
console.log(`served: ${served.description.length} characters, sha256 ${sha256(served.description)}, ends with a newline: ${served.description.endsWith('\n')}`);
console.log(`emitted: ${description.length} characters, ends with a newline: ${description.endsWith('\n')}`);
check('byte-identical to the served description', description === served.description);
function lineDiff(a: string[], b: string[]): { op: ' ' | '-' | '+'; line: string; at: number }[] {
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      (table[i] as number[])[j] = a[i] === b[j] ? ((table[i + 1] as number[])[j + 1] as number) + 1 : Math.max((table[i + 1] as number[])[j] as number, (table[i] as number[])[j + 1] as number);
  const out: { op: ' ' | '-' | '+'; line: string; at: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) out.push({ op: ' ', line: a[i++] as string, at: j++ + 1 });
    else if (j < b.length && (i >= a.length || ((table[i] as number[])[j + 1] as number) >= ((table[i + 1] as number[])[j] as number))) out.push({ op: '+', line: b[j] as string, at: j++ + 1 });
    else out.push({ op: '-', line: a[i] as string, at: i++ + 1 });
  }
  return out;
}
const emittedLines = description.split('\n');
const servedLines = served.description.replace(/\n$/, '').split('\n');
const diff = lineDiff(emittedLines, servedLines);
const kindOf = (lines: string[], at: number) => {
  for (let index = at - 1; index >= 0; index--) {
    const kind = /^- `(\w+)`: /.exec(lines[index] ?? '');
    if (kind) return kind[1];
  }
  return '(opening)';
};
const touched = new Set<string>();
console.log('lines only in the emitted text are marked -, lines only in the served text +:');
for (const entry of diff) {
  if (entry.op === ' ') continue;
  const kind = kindOf(entry.op === '-' ? emittedLines : servedLines, entry.at);
  touched.add(kind ?? '');
  console.log(`  ${entry.op} [${kind}] ${entry.line}`);
}
console.log(`identical lines: ${diff.filter((entry) => entry.op === ' ').length}; only emitted: ${diff.filter((entry) => entry.op === '-').length}; only served: ${diff.filter((entry) => entry.op === '+').length}`);
console.log(`kinds whose block differs: ${[...touched].join(', ') || '(none)'}`);

console.log('\n## D. The reference page against the served description, item by item');
console.log(`page: ${page.items.length} list items; served: ${theirs.items.length} list items`);
const servedKinds = new Map<string, string[]>();
const pageKinds = new Map<string, string[]>();
const group = (items: Item[], isKind: (item: Item) => boolean, into: Map<string, string[]>) => {
  let current = '';
  for (const item of items) {
    if (isKind(item)) {
      current = /^`(\w+)`: /.exec(item.text)?.[1] ?? '';
      into.set(current, []);
    }
    into.get(current)?.push(item.text);
  }
};
group(page.items, (item) => item.text.endsWith(' Schema:'), pageKinds);
group(theirs.items, (item) => item.depth === 0, servedKinds);
const differing = [...new Set([...pageKinds.keys(), ...servedKinds.keys()])].filter(
  (kind) => JSON.stringify(pageKinds.get(kind)) !== JSON.stringify(servedKinds.get(kind)),
);
console.log(`kinds on the page: ${pageKinds.size}; kinds served: ${servedKinds.size}`);
console.log(`kinds whose text differs between the page and the served description: ${differing.length} (${differing.join(', ')})`);
check('opening paragraphs equal between the page and the served description', JSON.stringify(page.paragraphs) === JSON.stringify(theirs.paragraphs));

// ---------------------------------------------------------------------------------------------
console.log('\n## E. The emitted definition against the served definition');
const resolve = (node: any, defs: any): any => {
  if (Array.isArray(node)) return node.map((child) => resolve(child, defs));
  if (node === null || typeof node !== 'object') return node;
  const { $ref, $defs: _defs, ...rest } = node;
  const target = typeof $ref === 'string' ? resolve(defs[$ref.replace('#/$defs/', '')], defs) : {};
  const out: any = { ...target };
  for (const [key, value] of Object.entries(rest)) out[key] = resolve(value, defs);
  return out;
};
const servedResolved = {
  name: served.name,
  annotations: served.annotations,
  inputSchema: resolve(served.inputSchema, served.inputSchema.$defs ?? {}),
  outputSchema: resolve(served.outputSchema, served.outputSchema.$defs ?? {}),
};
const emittedComparable = {
  name: emitted.name,
  annotations: emitted.annotations,
  inputSchema: emitted.inputSchema,
  outputSchema: emitted.outputSchema,
};
const structural: string[] = [];
const texts: [string, string | undefined, string | undefined][] = [];
const walk = (a: any, b: any, path: string) => {
  const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (isObject(a) && isObject(b)) {
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const at = `${path}.${key}`;
      if (key === 'description' && (typeof a[key] === 'string' || typeof b[key] === 'string')) {
        texts.push([at, a[key], b[key]]);
      } else if (!(key in a)) structural.push(`${at}\n         suite : (absent)\n         served: ${JSON.stringify(b[key])}`);
      else if (!(key in b)) structural.push(`${at}\n         suite : ${JSON.stringify(a[key])}\n         served: (absent)`);
      else walk(a[key], b[key], at);
    }
  } else if (JSON.stringify(a) !== JSON.stringify(b)) {
    structural.push(`${path}\n         suite : ${JSON.stringify(a)}\n         served: ${JSON.stringify(b)}`);
  }
};
walk(emittedComparable, servedResolved, '');
console.log(`Every member of name, annotations, inputSchema, and outputSchema was walked (served $ref resolved); ${structural.length} differ outside description texts:`);
for (const line of structural) console.log(`DIFFER ${line}`);
console.log('\nSchema description texts:');
for (const [at, a, b] of texts) {
  const same = a === b;
  console.log(`${same ? 'SAME  ' : 'DIFFER'} ${at}`);
  if (!same) console.log(`         suite : ${JSON.stringify(a)}\n         served: ${JSON.stringify(b)}`);
}
console.log(`\nemitted _meta: ${JSON.stringify(emitted._meta)}`);
console.log('\nemitted definition (description replaced by its length):');
console.log(JSON.stringify({ ...emitted, description: `(${description.length} characters)` }, null, 2));
console.log('\nserved definition (description replaced by its length):');
console.log(JSON.stringify({ ...served, description: `(${served.description.length} characters)` }, null, 2));

// ---------------------------------------------------------------------------------------------
console.log('\n## F. Hints and provenance against the reference page');
const html = pageBytes.toString('utf8');
const line = /Destructive Hint: (\S+) \| Idempotent Hint: (\S+) \| Read Only Hint: (\S+) \| Open World Hint: (\S+?)</.exec(html);
if (!line) throw new Error('Tool Annotations line not found on the page');
console.log(`page Tool Annotations: ${line[0].slice(0, -1)}`);
const mark = (value: string | undefined) => (value === '\u2705' ? true : value === '\u274c' ? false : undefined);
const pageHints = { readOnlyHint: mark(line[3]), destructiveHint: mark(line[1]), idempotentHint: mark(line[2]), openWorldHint: mark(line[4]) };
console.log(`page   : ${JSON.stringify(pageHints)}`);
console.log(`suite  : ${JSON.stringify(emitted.annotations)}`);
const { title: _title, ...servedHints } = served.annotations;
console.log(`served : ${JSON.stringify(servedHints)}`);
const same = (a: any, b: any) => ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'].every((k) => a[k] === b[k] && typeof a[k] === 'boolean');
check('the four hints the suite serves equal the page\'s Tool Annotations', same(emitted.annotations, pageHints));
check('the four hints the suite serves equal the ones Google serves', same(emitted.annotations, servedHints));
check('the suite serves exactly four annotation members', Object.keys(emitted.annotations).length === 4);
const source = emitted._meta?.['com.simiancraft.google-mcp/source'];
console.log(`suite _meta source: ${source}`);
const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
console.log(`page canonical link: ${canonical}`);
check('the served source is the page that was fetched', source === 'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_spreadsheet' && canonical === source);
check('the name is the same on all three', emitted.name === 'update_spreadsheet' && served.name === emitted.name && html.includes('<code translate="no" dir="ltr">update_spreadsheet</code>'));

console.log(`\n${failures} FAIL lines. A FAIL in section C is expected: the definition transcribes the page, and the page and the served text differ (section D).`);
