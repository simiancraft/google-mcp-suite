// Record every property the projector actually reads from a maximal REST
// Spreadsheet (lazily instantiated from the discovery document) and compare
// the read set with the paths the fields mask selects.
// Usage: bun reads-vs-mask.ts <repo-root> <discovery.json>
const [root, discoveryPath] = process.argv.slice(2);
const { spreadsheetFields, projectSpreadsheet } = await import(`${root}/src/sheets/lib/spreadsheet.ts`);
const { SpreadsheetReadout } = await import(`${root}/src/sheets/entities/Spreadsheet.ts`);
const discovery = await Bun.file(discoveryPath as string).json();
const schemas = discovery.schemas;
console.log(`discovery: sheets v4 revision ${discovery.revision}`);

function scalar(prop: any) {
  if (prop.enum) return prop.enum.find((v: string) => !v.endsWith('_UNSPECIFIED'));
  if (prop.type === 'boolean') return true;
  if (prop.type === 'integer' || prop.type === 'number') return 1;
  return 'x';
}
/** A lazy maximal instance of a discovery schema that records each property read. */
function lazy(schemaName: string, path: string, reads: Set<string>, unknown: Set<string>, omit: Set<string>): any {
  const props = schemas[schemaName].properties;
  const cache = new Map<string, unknown>();
  return new Proxy({}, {
    get(_t, key) {
      if (typeof key !== 'string') return undefined;
      const here = path ? `${path}.${key}` : key;
      const prop = props[key];
      if (!prop) { if (key !== 'then' && key !== 'toJSON') unknown.add(here); return undefined; }
      reads.add(here);
      if (omit.has(key)) return undefined;
      if (!cache.has(key)) {
        const make = (p: any): unknown => (p.$ref ? lazy(p.$ref, here, reads, unknown, omit) : scalar(p));
        cache.set(key, prop.type === 'array' ? [make(prop.items)] : make(prop));
      }
      return cache.get(key);
    },
    ownKeys() { unknown.add(`${path || '<root>'} was enumerated (spread or Object.keys)`); return []; },
  });
}
type Tree = { [k: string]: Tree | true };
function parse(fields: string): Tree {
  let at = 0;
  const group = (): Tree => {
    const tree: Tree = {};
    while (at < fields.length && fields[at] !== ')') {
      const start = at;
      while (at < fields.length && !'(),'.includes(fields[at] as string)) at += 1;
      const name = fields.slice(start, at);
      if (fields[at] === '(') { at += 1; tree[name] = group(); at += 1; } else tree[name] = true;
      if (fields[at] === ',') at += 1;
    }
    return tree;
  };
  return group();
}
/** Mask nodes down to the whole-selected collections; `true` leaves are kept as a prefix. */
function nodes(tree: Tree, path: string, out: Set<string>, whole: Set<string>) {
  for (const [k, v] of Object.entries(tree)) {
    const here = path ? `${path}.${k}` : k;
    out.add(here);
    if (v === true) whole.add(here); else nodes(v, here, out, whole);
  }
}
let failures = 0;
for (const [comments, grid] of [[false, false], [true, false], [false, true], [true, true]] as const) {
  const reads = new Set<string>();
  const unknown = new Set<string>();
  // Run 1: everything present. Run 2: modern color styles absent, so the legacy fallbacks are read.
  let parsed = true;
  for (const omit of [new Set<string>(), new Set(['backgroundColorStyle', 'foregroundColorStyle'])]) {
    const result = projectSpreadsheet(lazy('Spreadsheet', '', reads, unknown, omit), comments, grid);
    parsed &&= SpreadsheetReadout.safeParse(JSON.parse(JSON.stringify(result))).success;
  }
  const selected = new Set<string>();
  const whole = new Set<string>();
  nodes(parse(spreadsheetFields(comments, grid)), '', selected, whole);
  const covered = (p: string) => selected.has(p) || [...whole].some((w) => p.startsWith(`${w}.`));
  const readNotSelected = [...reads].filter((p) => !covered(p)).sort();
  const selectedNotRead = [...selected].filter((p) => !reads.has(p)).sort();
  if (readNotSelected.length || selectedNotRead.length || unknown.size || !parsed) failures += 1;
  console.log(`comments=${comments} grid=${grid}: projector read ${reads.size} distinct paths; mask selects ${selected.size} nodes`);
  console.log(`  read but not selected by the mask: ${readNotSelected.join(', ') || '(none)'}`);
  console.log(`  selected by the mask but never read: ${selectedNotRead.join(', ') || '(none)'}`);
  console.log(`  reads outside the discovery schema: ${[...unknown].join(', ') || '(none)'}`);
  console.log(`  projected result parses through SpreadsheetReadout: ${parsed}`);
}
console.log(failures === 0 ? 'RESULT: for all four opt-in combinations the projector reads exactly what the mask selects' : `RESULT: ${failures} combination(s) disagree`);
process.exit(failures === 0 ? 0 : 1);
