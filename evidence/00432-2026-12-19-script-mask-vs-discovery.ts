// Walk every path of the four spreadsheetFields() masks against the Sheets v4
// discovery document, and compare the readout's closed enums with Google's.
// Usage: bun mask-vs-discovery.ts <repo-root> <discovery.json>
const [root, discoveryPath] = process.argv.slice(2);
const { spreadsheetFields } = await import(`${root}/src/sheets/lib/spreadsheet.ts`);
const { GridData } = await import(`${root}/src/sheets/entities/GridData.ts`);
const { z } = await import(`${root}/node_modules/zod/index.js`);
const discovery = await Bun.file(discoveryPath as string).json();
const schemas = discovery.schemas;
console.log(`discovery: sheets v4 revision ${discovery.revision}`);

type Tree = { [k: string]: Tree | true };
function parse(fields: string): Tree {
  let at = 0;
  const group = (): Tree => {
    const tree: Tree = {};
    while (at < fields.length && fields[at] !== ')') {
      const start = at;
      while (at < fields.length && !'(),'.includes(fields[at] as string)) at += 1;
      const name = fields.slice(start, at);
      if (!name) throw new Error(`empty field name at ${at}`);
      if (fields[at] === '(') { at += 1; tree[name] = group(); if (fields[at] !== ')') throw new Error('unbalanced'); at += 1; }
      else tree[name] = true;
      if (fields[at] === ',') at += 1;
    }
    return tree;
  };
  const tree = group();
  if (at !== fields.length) throw new Error(`unbalanced mask, stopped at ${at} of ${fields.length}`);
  return tree;
}
const resolve = (prop: any): string | undefined => prop.$ref ?? prop.items?.$ref;
let failures = 0;
function walk(tree: Tree, schemaName: string, path: string, leaves: string[]) {
  const props = schemas[schemaName]?.properties;
  for (const [field, sub] of Object.entries(tree)) {
    const here = path ? `${path}.${field}` : field;
    const prop = props?.[field];
    if (!prop) { failures += 1; console.log(`  MISSING ${here} (not a property of ${schemaName})`); continue; }
    if (sub === true) { leaves.push(here); continue; }
    const next = resolve(prop);
    if (!next) { failures += 1; console.log(`  NOT-AN-OBJECT ${here} has a sub-selection but ${schemaName}.${field} is scalar`); continue; }
    walk(sub, next, here, leaves);
  }
}
for (const [comments, grid] of [[false, false], [true, false], [false, true], [true, true]] as const) {
  const mask = spreadsheetFields(comments, grid);
  const leaves: string[] = [];
  const before = failures;
  walk(parse(mask), 'Spreadsheet', '', leaves);
  console.log(`mask(comments=${comments}, grid=${grid}): ${mask.length} chars, ${leaves.length} leaf paths, ${failures - before} unresolved`);
}

// Which CellData / CellFormat / TextFormat / GridData / RowData properties the grid mask leaves out.
const gridTree = (parse(spreadsheetFields(false, true)).sheets as Tree).data as Tree;
const cellTree = ((gridTree.rowData as Tree).values) as Tree;
const left = (schemaName: string, tree: Tree) =>
  Object.keys(schemas[schemaName].properties).filter((k) => !(k in tree)).sort().join(', ') || '(none)';
console.log(`GridData not selected: ${left('GridData', gridTree)}`);
console.log(`RowData not selected: ${left('RowData', gridTree.rowData as Tree)}`);
console.log(`CellData not selected: ${left('CellData', cellTree)}`);
console.log(`ExtendedValue not selected: ${left('ExtendedValue', cellTree.userEnteredValue as Tree)}`);
console.log(`ErrorValue not selected: ${left('ErrorValue', (cellTree.effectiveValue as Tree).errorValue as Tree)}`);
console.log(`CellFormat not selected: ${left('CellFormat', cellTree.userEnteredFormat as Tree)}`);
const tf = (cellTree.userEnteredFormat as Tree).textFormat as Tree;
console.log(`TextFormat not selected: ${left('TextFormat', tf)}`);
console.log(`TextFormatRun not selected: ${left('TextFormatRun', cellTree.textFormatRuns as Tree)}`);
console.log(`Color not selected: ${left('Color', tf.foregroundColor as Tree)}`);
console.log(`ColorStyle not selected: ${left('ColorStyle', tf.foregroundColorStyle as Tree)}`);
const dv = cellTree.dataValidation as Tree;
console.log(`DataValidationRule not selected: ${left('DataValidationRule', dv)}`);
console.log(`BooleanCondition not selected: ${left('BooleanCondition', dv.condition as Tree)}`);
const cv = (dv.condition as Tree).values as Tree;
console.log(`ConditionValue not selected: ${left('ConditionValue', cv)}`);
console.log(`DropdownStyle not selected: ${left('DropdownStyle', cv.dropdownStyle as Tree)}`);

// Closed enums of the readout schema against Google's enums (minus *_UNSPECIFIED).
const json: any = z.toJSONSchema(GridData, { io: 'output' });
const cell = json.properties.rowData.items.properties.values.items.properties;
const enumPairs: [string, string[], string, string][] = [
  ['errorValue.type', cell.effectiveValue.properties.errorValue.properties.type.enum, 'ErrorValue', 'type'],
  ['dataValidation.customUiMode', cell.dataValidation.properties.customUiMode.enum, 'DataValidationRule', 'customUiMode'],
  ['dataValidation.condition.type', cell.dataValidation.properties.condition.properties.type.enum, 'BooleanCondition', 'type'],
  ['condition.values[].relativeDate', cell.dataValidation.properties.condition.properties.values.items.properties.relativeDate.enum, 'ConditionValue', 'relativeDate'],
  ['numberFormat.type', cell.userEnteredFormat.properties.numberFormat.properties.type.enum, 'NumberFormat', 'type'],
  ['horizontalAlignment', cell.userEnteredFormat.properties.horizontalAlignment.enum, 'CellFormat', 'horizontalAlignment'],
  ['verticalAlignment', cell.userEnteredFormat.properties.verticalAlignment.enum, 'CellFormat', 'verticalAlignment'],
  ['wrapStrategy', cell.userEnteredFormat.properties.wrapStrategy.enum, 'CellFormat', 'wrapStrategy'],
  ['colorStyle.themeColor', cell.userEnteredFormat.properties.backgroundColorStyle.properties.themeColor.enum, 'ColorStyle', 'themeColor'],
];
for (const [label, ours, schemaName, field] of enumPairs) {
  const theirs: string[] = schemas[schemaName].properties[field].enum.filter((v: string) => !v.endsWith('_UNSPECIFIED'));
  const missing = theirs.filter((v) => !ours.includes(v));
  const extra = ours.filter((v) => !theirs.includes(v));
  if (extra.length) failures += 1;
  console.log(`enum ${label}: readout ${ours.length}, Google ${theirs.length}; Google values the readout drops: ${missing.join(', ') || '(none)'}; readout values Google lacks: ${extra.join(', ') || '(none)'}`);
}
console.log(failures === 0 ? 'RESULT: every mask path resolves and no readout enum value is unknown to Google' : `RESULT: ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
