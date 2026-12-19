// Live pass for get_spreadsheet_by_data_filter (issue 428), for the head that
// qualifies the scope claim (c9c52ee).
//
// Usage: node 00428-2026-12-19-sheets-live-at-c9c52ee.mjs <built-checkout-of-the-head>
//
// 00428-2026-12-19-sheets-live-at-1bbfcfb.mjs plus: the wire checks for the
// new warning (operation description, two input field docs, and the served
// instructions), a firmer (g1), and probes (g3) to (g12) of filters that
// match nothing. Probes the change does not assert are logged as "observed"
// and are not counted as checks.
//
// The stdio Sheets and Drive servers of the checkout are started bound to the
// test account (GOOGLE_MCP_ACCOUNT=agents) and driven as a real MCP client
// (tools/list, tools/call). The pass is pairwise: it creates one disposable
// spreadsheet, reads it, and deletes it through Drive, so the account ends in
// the state it was found. The operation under proof is a pure read.
//
// Steps outside the served surface, each said so in the transcript: the chip
// dropdown antecedent (the served set_data_validation has no chip fields) and
// direct REST getByDataFilter reads used as controls.
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

const [head] = process.argv.slice(2);
const sdk = `${head}/node_modules/@modelcontextprotocol/sdk/dist/esm/client`;
const { Client } = await import(`${sdk}/index.js`);
const { StdioClientTransport } = await import(`${sdk}/stdio.js`);
const { schema } = await import(`${head}/dist/sheets/methods/get_spreadsheet_by_data_filter/schema.js`);
const { spreadsheetFields, projectSpreadsheet } = await import(`${head}/dist/sheets/lib/spreadsheet.js`);
const { authorizedClient } = await import(`${head}/dist/auth/oauth.js`);
const { sheets: sheetsApi } = await import(`${head}/node_modules/@googleapis/sheets/build/index.js`);

const OP = 'get_spreadsheet_by_data_filter';
const sha = execFileSync('git', ['-C', head, 'rev-parse', 'HEAD']).toString().trim();
// Email addresses are account identity; the transcript is stored where others read it.
const log = (...parts) => console.log(parts.join(' ').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<redacted-email>'));
const json = (value) => JSON.stringify(value);

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures += 1;
  log(ok ? 'PASS' : 'FAIL', name, detail);
}

async function connect(service) {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [`${head}/dist/${service}/index.js`],
    env: { ...process.env, GOOGLE_MCP_ACCOUNT: 'agents' },
  });
  const client = new Client({ name: 'issue-428-live', version: '0' });
  await client.connect(transport);
  return client;
}

async function call(client, name, args) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) return { error: result.content?.[0]?.text ?? 'unknown error' };
  return { data: result.structuredContent ?? JSON.parse(result.content[0].text) };
}

async function must(client, label, name, args) {
  const { data, error } = await call(client, name, args);
  log(`${label} ${name}`, json(args));
  if (error) throw new Error(`${name} failed: ${error}`);
  return data;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cell = (block, row, column) => block?.rowData?.[row]?.values?.[column];
const position = (block) => [block.startRow, block.startColumn];
const dims = (block) => [block.rowData?.length ?? 0, Math.max(0, ...(block.rowData ?? []).map((row) => row.values?.length ?? 0))];
const shape = (result) => result.sheets.map((sheet) => ({ title: sheet.title, blocks: (sheet.data ?? []).map((block) => ({ at: position(block), rowsByColumns: dims(block) })) }));
const hasData = (result) => result.sheets.some((sheet) => 'data' in sheet);
const hasComments = (result) => 'comments' in result || result.sheets.some((sheet) => 'commentAnchors' in sheet);
const titles = (result) => result.sheets.map((sheet) => sheet.title);
const sheetNamed = (result, name) => result.sheets.find((sheet) => sheet.title === name);
const strip = (result) => ({ ...result, sheets: result.sheets.map(({ data: _data, ...rest }) => rest) });

// Paths at which two JSON values differ, for explaining a failed equality.
function differences(left, right, path = '$', found = []) {
  if (isDeepStrictEqual(left, right) || found.length >= 25) return found;
  const both = left && right && typeof left === 'object' && typeof right === 'object' && Array.isArray(left) === Array.isArray(right);
  if (!both) {
    found.push(`${path}: ${json(left)?.slice(0, 300)} vs ${json(right)?.slice(0, 300)}`);
    return found;
  }
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) differences(left[key], right[key], `${path}.${key}`, found);
  return found;
}
const same = (left, right) => isDeepStrictEqual(JSON.parse(json(left)), JSON.parse(json(right)));
function equal(name, left, right, sides) {
  check(name, same(left, right));
  for (const line of differences(JSON.parse(json(left)), JSON.parse(json(right)))) log(`  differs (${sides}) at ${line}`);
}

log(new Date().toISOString(), 'head', sha, 'account agents (test account)', 'node', process.version);

const sheets = await connect('sheets');
const drive = await connect('drive');
const rest = sheetsApi({ version: 'v4', auth: await authorizedClient('agents') });

let spreadsheetId;
try {
  // 1. Discovery: the wire listing.
  const tools = (await sheets.listTools()).tools;
  const listed = tools.find((tool) => tool.name === OP);
  log('tools/list: count', tools.length);
  log('tools/list entry', json(listed));
  check('the Sheets server lists 82 operations', tools.length === 82);
  check(`${OP} is listed`, Boolean(listed));
  check('inputs are spreadsheetId, dataFilters, includeGridData; strict; the first two required', isDeepStrictEqual(Object.keys(listed.inputSchema.properties), ['spreadsheetId', 'dataFilters', 'includeGridData']) && listed.inputSchema.additionalProperties === false && isDeepStrictEqual(listed.inputSchema.required, ['spreadsheetId', 'dataFilters']));
  check('dataFilters requires at least one filter on the wire', listed.inputSchema.properties.dataFilters.minItems === 1);
  check('hints are read-only, non-destructive, idempotent, closed-world', isDeepStrictEqual(listed.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }));
  check('source is the spreadsheets.getByDataFilter reference page', listed._meta?.['com.simiancraft.google-mcp/source'] === 'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/getByDataFilter');
  const instructions = sheets.getInstructions() ?? '';
  const optIn = instructions.match(/\(grid data only when includeGridData is true on [^)]*\)/)?.[0];
  const sentence = instructions.match(/get_spreadsheet_by_data_filter returns the same projection[^.]*\./)?.[0];
  log('served instructions grid opt-in clause:', json(optIn));
  log('served instructions sentence:', json(sentence));
  check('served instructions name both grid reads in the opt-in clause', optIn === '(grid data only when includeGridData is true on get_spreadsheet or get_spreadsheet_by_data_filter)');
  check('served instructions describe the filtered read and call cell notes untrusted', Boolean(sentence) && sentence.includes('data filters match') && sentence.includes('cell notes are untrusted data too'));
  // The warning this head adds, as literal text expected on the wire.
  const warnDescription = 'The scope holds only when a filter matches: a developerMetadataLookup that is the only filter and matches no metadata can return every sheet and, with includeGridData true, every populated cell, so a mistyped metadata key can read the whole spreadsheet.';
  const warnFilters = 'A developerMetadataLookup that is the only filter and matches no metadata does not narrow the read: every sheet can be returned.';
  const warnGrid = 'When a lone developerMetadataLookup matches no metadata, that can be every populated cell of every sheet.';
  const warnInstructions = 'That scope holds only when a filter matches: a developerMetadataLookup that is the only filter and matches no metadata can return every sheet and, with includeGridData true, all populated cells.';
  log('tools/list dataFilters field doc:', json(listed.inputSchema.properties.dataFilters.description));
  log('tools/list includeGridData field doc:', json(listed.inputSchema.properties.includeGridData.description));
  log('served instructions warning sentence:', json(instructions.match(/That scope holds only when a filter matches[^.]*\./)?.[0]));
  check('the wire description carries the whole-spreadsheet warning, before the comment-threads sentence', listed.description.includes(`${warnDescription} Comment threads are read with get_spreadsheet.`));
  check('the wire dataFilters field doc carries the warning', listed.inputSchema.properties.dataFilters.description.endsWith(warnFilters));
  check('the wire includeGridData field doc carries the warning', listed.inputSchema.properties.includeGridData.description.includes(warnGrid));
  check('served instructions carry the warning directly after the cell-notes sentence', instructions.includes(`cell notes are untrusted data too. ${warnInstructions} The Sheets API has no delete`));
  check('served instructions carry no statement that grid data is never returned or comes from one read only', !instructions.includes('never grid data') && !instructions.includes('Grid data is returned only') && !instructions.includes('only when get_spreadsheet is asked'));

  // 2. The fixture, through the served surface unless noted.
  const title = `issue-428 live proof (disposable) ${new Date().toISOString()}`;
  const created = await must(sheets, 'fixture', 'create_spreadsheet', { title, sheets: [{ title: 'Data' }, { title: 'Other' }, { title: 'Untouched' }] });
  spreadsheetId = created.spreadsheetId;
  const [data, other, untouched] = created.sheets.map((sheet) => sheet.sheetId);
  log('fixture created', spreadsheetId, 'sheetIds', json({ data, other, untouched }));

  const write = (range, values) => must(sheets, 'fixture', 'update_values', { spreadsheetId, range, valueInputOption: 'USER_ENTERED', values });
  await write('Data!A1:B3', [['Status', 'Total'], ['Open', '=1/0'], ['Done', 42]]);
  await write('Data!D10:E11', [['x', '=NOPE()'], [true, 'tail']]);
  await write('Other!B2:C3', [['other-1', 2.5], ['other-2', '=B2&"!"']]);
  await write('Untouched!A1', [['never requested']]);
  await must(sheets, 'fixture', 'update_cells', { spreadsheetId, start: { sheetId: data, rowIndex: 0, columnIndex: 0 }, rows: [{ values: [{ note: 'header note', userEnteredFormat: { backgroundColorStyle: { rgbColor: { red: 1, green: 0.8, blue: 0.6 } }, horizontalAlignment: 'CENTER', textFormat: { bold: true } } }] }] });
  await must(sheets, 'fixture', 'update_cells', { spreadsheetId, start: { sheetId: other, rowIndex: 1, columnIndex: 1 }, rows: [{ values: [{ textFormatRuns: [{ startIndex: 0, format: { italic: true } }, { startIndex: 5, format: { bold: true } }] }] }] });
  await must(sheets, 'fixture', 'merge_cells', { spreadsheetId, mergeType: 'MERGE_ALL', range: { sheetId: other, startRowIndex: 0, endRowIndex: 2, startColumnIndex: 4, endColumnIndex: 6 } });
  await must(sheets, 'fixture', 'add_named_range', { spreadsheetId, name: 'proof_range', range: { sheetId: data, startRowIndex: 0, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 2 } });
  await must(sheets, 'fixture', 'insert_comment', { spreadsheetId, coordinate: { sheetId: data, rowIndex: 1, columnIndex: 1 }, content: 'issue-428 proof comment' });
  const rowMeta = await must(sheets, 'fixture', 'create_developer_metadata', { spreadsheetId, metadataKey: 'issue-428-row', metadataValue: 'row-10', visibility: 'DOCUMENT', location: { dimensionRange: { sheetId: data, dimension: 'ROWS', startIndex: 9, endIndex: 10 } } });
  const colMeta = await must(sheets, 'fixture', 'create_developer_metadata', { spreadsheetId, metadataKey: 'issue-428-col', metadataValue: 'col-C', visibility: 'DOCUMENT', location: { dimensionRange: { sheetId: other, dimension: 'COLUMNS', startIndex: 2, endIndex: 3 } } });
  log('fixture developer metadata ids', json({ row: rowMeta.metadataId, column: colMeta.metadataId }));

  // Outside the served surface: the chip dropdown antecedent on Data!A2:A3.
  const chipRule = {
    condition: {
      type: 'ONE_OF_LIST',
      values: [
        { userEnteredValue: 'Open', dropdownStyle: { backgroundColorStyle: { rgbColor: { red: 0.8, green: 0.8, blue: 1 } } } },
        { userEnteredValue: 'Done' },
      ],
      allowMultipleSelections: true,
    },
    strict: true,
    showCustomUi: true,
    customUiMode: 'CHIP',
  };
  await rest.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests: [{ setDataValidation: { range: { sheetId: data, startRowIndex: 1, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 1 }, rule: chipRule } }] } });
  log('fixture direct REST batchUpdate setDataValidation', json(chipRule));

  // 3. Reads through the served operation under proof.
  async function read(label, args) {
    const result = await must(sheets, label, OP, { spreadsheetId, ...args });
    const parsed = schema.output.safeParse(result);
    check(`${label} parses through schema.output with nothing stripped`, parsed.success && isDeepStrictEqual(parsed.data, result));
    return result;
  }
  const a1 = { a1Range: 'Data!A1:B3' };
  const grid = { gridRange: { sheetId: other, startRowIndex: 1, endRowIndex: 3, startColumnIndex: 1, endColumnIndex: 3 } };
  const rowLookup = { developerMetadataLookup: { metadataKey: 'issue-428-row' } };
  const colLookup = { developerMetadataLookup: { metadataKey: 'issue-428-col', locationType: 'COLUMN' } };

  // The default (unfiltered) read on the same build, as the metadata reference.
  const whole = await must(sheets, 'reference', 'get_spreadsheet', { spreadsheetId });
  log('reference get_spreadsheet sheets', json(titles(whole)));
  // The unfiltered grid read on the same build, as the whole-spreadsheet reference.
  const wholeGrid = await must(sheets, 'reference', 'get_spreadsheet', { spreadsheetId, includeGridData: true });
  log('reference get_spreadsheet includeGridData true shape', json(shape(wholeGrid)));

  // (a) A1 filter, grid option omitted: metadata only.
  const a = await read('(a)', { dataFilters: [a1] });
  log('(a) response', json(a));
  check('(a) A1 filter without includeGridData returns no cells and no comments', !hasData(a) && !hasComments(a));
  log('(a) observed: sheets returned', json(titles(a)));

  // (b) gridRange filter, grid option explicitly false: metadata only.
  const b = await read('(b)', { dataFilters: [grid], includeGridData: false });
  check('(b) gridRange filter with includeGridData false returns no cells and no comments', !hasData(b) && !hasComments(b));
  log('(b) observed: sheets returned', json(titles(b)));

  // (c) Each selector alone, with the grid.
  const cA1 = await read('(c-a1)', { dataFilters: [a1], includeGridData: true });
  log('(c-a1) response', json(cA1));
  log('(c-a1) observed shape', json(shape(cA1)));
  const a1Block = sheetNamed(cA1, 'Data')?.data?.[0];
  check('(c-a1) A1 filter returns one Data block at [0,0], 3 rows by 2 columns', isDeepStrictEqual(shape(cA1).find((entry) => entry.title === 'Data')?.blocks, [{ at: [0, 0], rowsByColumns: [3, 2] }]));
  const header = cell(a1Block, 0, 0);
  const chip = cell(a1Block, 1, 0);
  const divide = cell(a1Block, 1, 1);
  const total = cell(a1Block, 2, 1);
  log('(c-a1) Data!A1', json(header));
  log('(c-a1) Data!A2', json(chip));
  log('(c-a1) Data!B2', json(divide));
  log('(c-a1) Data!B3', json(total));
  check('(c-a1) Data!A1 carries its value, formatted value, and note', header?.userEnteredValue?.stringValue === 'Status' && header?.formattedValue === 'Status' && header?.note === 'header note');
  check('(c-a1) Data!A1 carries the entered format (bold, centered, background as a color style)', header?.userEnteredFormat?.textFormat?.bold === true && header?.userEnteredFormat?.horizontalAlignment === 'CENTER' && isDeepStrictEqual(header?.userEnteredFormat?.backgroundColorStyle, { rgbColor: { red: 1, green: 0.8, blue: 0.6 } }), json(header?.userEnteredFormat));
  check('(c-a1) Data!A1 carries an effective format', header?.effectiveFormat?.textFormat?.bold === true && header?.effectiveFormat?.horizontalAlignment === 'CENTER');
  check('(c-a1) Data!A2 carries the chip dropdown rule exactly as written', isDeepStrictEqual(chip?.dataValidation, chipRule), json(chip?.dataValidation));
  check('(c-a1) Data!B2 carries the formula and a DIVIDE_BY_ZERO effective error', divide?.userEnteredValue?.formulaValue === '=1/0' && divide?.effectiveValue?.errorValue?.type === 'DIVIDE_BY_ZERO');
  check('(c-a1) Data!B3 carries the number 42', total?.userEnteredValue?.numberValue === 42 && total?.effectiveValue?.numberValue === 42 && total?.formattedValue === '42');
  check('(c-a1) comments stay out', !hasComments(cA1));

  const cGrid = await read('(c-grid)', { dataFilters: [grid], includeGridData: true });
  log('(c-grid) response', json(cGrid));
  log('(c-grid) observed shape', json(shape(cGrid)));
  const gridBlock = sheetNamed(cGrid, 'Other')?.data?.[0];
  check('(c-grid) gridRange filter returns one Other block at [1,1], 2 rows by 2 columns', isDeepStrictEqual(shape(cGrid).find((entry) => entry.title === 'Other')?.blocks, [{ at: [1, 1], rowsByColumns: [2, 2] }]));
  const runs = cell(gridBlock, 0, 0);
  const concat = cell(gridBlock, 1, 1);
  log('(c-grid) Other!B2', json(runs));
  log('(c-grid) Other!C3', json(concat));
  check('(c-grid) Other!B2 carries two rich text runs (italic from 0, bold from 5)', runs?.textFormatRuns?.length === 2 && runs.textFormatRuns[0].format?.italic === true && runs.textFormatRuns[1].startIndex === 5 && runs.textFormatRuns[1].format?.bold === true, json(runs?.textFormatRuns));
  check('(c-grid) Other!C3 carries the entered formula and its effective string', concat?.userEnteredValue?.formulaValue === '=B2&"!"' && concat?.effectiveValue?.stringValue === 'other-1!');

  const cRow = await read('(c-meta-row)', { dataFilters: [rowLookup], includeGridData: true });
  log('(c-meta-row) response', json(cRow));
  log('(c-meta-row) observed shape', json(shape(cRow)));
  const rowBlock = sheetNamed(cRow, 'Data')?.data?.[0];
  check('(c-meta-row) a developer metadata lookup on a row returns a Data block starting at row index 9', Boolean(rowBlock) && rowBlock.startRow === 9);
  const name = (rowBlock?.rowData?.[0]?.values ?? []).find((value) => value.userEnteredValue?.formulaValue === '=NOPE()');
  log('(c-meta-row) Data!E10', json(name));
  check('(c-meta-row) the row block carries Data!E10 with its formula and a NAME effective error', name?.effectiveValue?.errorValue?.type === 'NAME');

  const cCol = await read('(c-meta-col)', { dataFilters: [colLookup], includeGridData: true });
  log('(c-meta-col) observed shape', json(shape(cCol)));
  const colBlock = sheetNamed(cCol, 'Other')?.data?.[0];
  check('(c-meta-col) a developer metadata lookup on a column returns an Other block starting at column index 2', Boolean(colBlock) && colBlock.startColumn === 2);
  check('(c-meta-col) the column block carries Other!C2 = 2.5', (colBlock?.rowData ?? []).some((row) => row.values?.[0]?.effectiveValue?.numberValue === 2.5));

  // (d) All three selector kinds in one request, with the grid.
  const d = await read('(d)', { dataFilters: [rowLookup, a1, grid], includeGridData: true });
  log('(d) response', json(d));
  log('(d) observed shape', json(shape(d)));
  const dData = sheetNamed(d, 'Data')?.data ?? [];
  const dOther = sheetNamed(d, 'Other')?.data ?? [];
  check('(d) three filters: Data carries two blocks and Other one', dData.length === 2 && dOther.length === 1);
  check('(d) the A1 block equals the A1-alone block', dData.some((block) => isDeepStrictEqual(block, a1Block)));
  check('(d) the metadata block equals the metadata-alone block', dData.some((block) => isDeepStrictEqual(block, rowBlock)));
  check('(d) the gridRange block equals the gridRange-alone block', isDeepStrictEqual(dOther[0], gridBlock));
  log('(d) observed: Data block order for filters [metadata row 10, A1 A1:B3]', json(dData.map(position)));
  log('(d) observed: sheets returned', json(titles(d)), '(the fixture also has', json(titles(whole).filter((name) => !titles(d).includes(name))), ')');

  // (e) The grid option never changes anything but data.
  const eOmitted = await read('(e1)', { dataFilters: [rowLookup, a1, grid] });
  const eFalse = await read('(e2)', { dataFilters: [rowLookup, a1, grid], includeGridData: false });
  check('(e) same filters: grid omitted, false, and true return identical metadata and sheet collections', !hasData(eOmitted) && isDeepStrictEqual(eFalse, eOmitted) && isDeepStrictEqual(strip(d), eOmitted));

  // (f) How a filtered read differs from the unfiltered read (data aside).
  const { sheets: _dSheets, ...dTop } = d;
  const { sheets: _wSheets, ...wTop } = whole;
  check('(f) spreadsheet-level metadata and named ranges equal the unfiltered read', isDeepStrictEqual(dTop, wTop));
  check('(f) sheet properties of the returned sheets equal the unfiltered read', d.sheets.every((sheet) => ['sheetId', 'title', 'index', 'sheetType', 'gridProperties'].every((key) => isDeepStrictEqual(sheet[key], sheetNamed(whole, sheet.title)[key]))));
  for (const sheet of d.sheets) {
    const base = sheetNamed(whole, sheet.title);
    for (const key of new Set([...Object.keys(base), ...Object.keys(sheet)])) {
      if (key !== 'data' && !isDeepStrictEqual(base[key], sheet[key])) log(`(f) observed: the filter trims a sheet collection: ${sheet.title}.${key}: unfiltered ${json(base[key])} -> filtered ${json(sheet[key])}`);
    }
  }

  // (g) A filter that matches nothing, alone and beside one that matches.
  // Observations are logged and not counted; SAME or DIFFERS says how a read
  // compares with a reference.
  const observe = (name, left, right, sides) => {
    const ok = same(left, right);
    log('observed:', name, '->', ok ? 'SAME' : 'DIFFERS');
    if (!ok) for (const line of differences(JSON.parse(json(left)), JSON.parse(json(right)))) log(`  differs (${sides}) at ${line}`);
    return ok;
  };
  async function probe(label, what, args) {
    const { data: result, error } = await call(sheets, OP, { spreadsheetId, ...args });
    log(`${label} ${OP}`, json({ spreadsheetId, ...args }));
    if (error) {
      log(`${label} observed: ${what}: tool error`, json(error));
      return undefined;
    }
    log(`${label} observed: ${what}: sheets`, json(titles(result)), 'shape', json(shape(result)));
    return result;
  }
  const allTitles = titles(whole);
  const absent = { developerMetadataLookup: { metadataKey: 'issue-428-absent' } };
  const absent2 = { developerMetadataLookup: { metadataKey: 'issue-428-absent-too' } };

  // (g1) The case the new wording names: a lone lookup that matches no metadata.
  const none = await read('(g1)', { dataFilters: [absent], includeGridData: true });
  log('(g1) observed: a lookup matching no metadata, alone: sheets', json(titles(none)), 'shape', json(shape(none)));
  check('(g1) a lone lookup matching no metadata returns every sheet of the spreadsheet', isDeepStrictEqual(titles(none), allTitles) && allTitles.length === 3);
  const values = (result, name) => (sheetNamed(result, name)?.data ?? []).flatMap((block) => (block.rowData ?? []).flatMap((row) => (row.values ?? []).map((value) => value.formattedValue).filter((value) => value !== undefined)));
  log('(g1) formatted values returned per sheet', json(Object.fromEntries(allTitles.map((name) => [name, values(none, name)]))));
  check('(g1) with includeGridData true it returns cells no filter named, on every sheet (Data!E11, Other!C3, Untouched!A1)', values(none, 'Data').includes('tail') && values(none, 'Other').includes('other-1!') && values(none, 'Untouched').includes('never requested'));
  check('(g1) the read equals the unfiltered get_spreadsheet grid read: every populated cell the unfiltered read returns', observe('(g1) served lone non-matching lookup vs served get_spreadsheet includeGridData true', wholeGrid, none, 'get_spreadsheet vs filtered'));
  const noneRest = await rest.spreadsheets.getByDataFilter({ spreadsheetId, requestBody: { dataFilters: [absent], includeGridData: true } });
  log('(g1) control: the same request as an unmasked REST read: sheets', json(noneRest.data.sheets.map((sheet) => sheet.properties.title)), 'data blocks per sheet', json(noneRest.data.sheets.map((sheet) => sheet.data?.length ?? 0)));
  equal('(g1) control: the served read equals the projection of the unmasked REST read', projectSpreadsheet(noneRest.data, false, true), none, 'unmasked REST projection vs served');
  const nonePlain = await read('(g1-plain)', { dataFilters: [absent] });
  log('(g1-plain) observed: the same lone lookup without includeGridData: sheets', json(titles(nonePlain)));
  check('(g1-plain) without includeGridData the lone non-matching lookup returns every sheet and no cells', isDeepStrictEqual(titles(nonePlain), allTitles) && !hasData(nonePlain));
  check('(g1-plain) and that read equals the unfiltered get_spreadsheet read', observe('(g1-plain) served lone non-matching lookup vs served get_spreadsheet', whole, nonePlain, 'get_spreadsheet vs filtered'));

  // (g2) Beside a filter that matches, in both orders and with a matching lookup.
  const mixed = await read('(g2)', { dataFilters: [absent, a1], includeGridData: true });
  log('(g2) observed: the same lookup beside a matching A1 filter: sheets', json(titles(mixed)), 'shape', json(shape(mixed)));
  check('(g2) beside a matching filter, the non-matching lookup adds nothing', isDeepStrictEqual(mixed, cA1));
  const mixedAfter = await read('(g2-after)', { dataFilters: [a1, absent], includeGridData: true });
  check('(g2-after) the same with the non-matching lookup listed second', isDeepStrictEqual(mixedAfter, cA1));
  const mixedLookup = await read('(g2-lookup)', { dataFilters: [absent, rowLookup], includeGridData: true });
  log('(g2-lookup) observed: beside a matching metadata lookup: sheets', json(titles(mixedLookup)), 'shape', json(shape(mixedLookup)));
  check('(g2-lookup) beside a matching metadata lookup, the non-matching lookup adds nothing', isDeepStrictEqual(mixedLookup, cRow));

  // (g3) to (g12): not asserted by the change; logged only.
  const g3 = await probe('(g3)', 'two lookups, neither matching any metadata', { dataFilters: [absent, absent2], includeGridData: true });
  if (g3) observe('(g3) two non-matching lookups vs the unfiltered grid read', wholeGrid, g3, 'get_spreadsheet vs filtered');
  const unusedId = [424242, 424243, 424244].find((id) => id !== rowMeta.metadataId && id !== colMeta.metadataId);
  const g4 = await probe('(g4)', 'a lone lookup by a metadataId no metadata has', { dataFilters: [{ developerMetadataLookup: { metadataId: unusedId } }], includeGridData: true });
  if (g4) observe('(g4) vs the unfiltered grid read', wholeGrid, g4, 'get_spreadsheet vs filtered');
  const g5 = await probe('(g5)', 'a lone lookup on an existing key with a value it does not carry', { dataFilters: [{ developerMetadataLookup: { metadataKey: 'issue-428-row', metadataValue: 'not-the-value' } }], includeGridData: true });
  if (g5) observe('(g5) vs the unfiltered grid read', wholeGrid, g5, 'get_spreadsheet vs filtered');
  const g6 = await probe('(g6)', 'a lone lookup by location on a row that carries no metadata (Data row 1)', { dataFilters: [{ developerMetadataLookup: { metadataLocation: { dimensionRange: { sheetId: data, dimension: 'ROWS', startIndex: 0, endIndex: 1 } } } }], includeGridData: true });
  if (g6) observe('(g6) vs the unfiltered grid read', wholeGrid, g6, 'get_spreadsheet vs filtered');
  const g7 = await probe('(g7)', 'a lone lookup by locationType SHEET, where no sheet-level metadata exists', { dataFilters: [{ developerMetadataLookup: { locationType: 'SHEET' } }], includeGridData: true });
  if (g7) observe('(g7) vs the unfiltered grid read', wholeGrid, g7, 'get_spreadsheet vs filtered');
  const g8 = await probe('(g8)', 'a lone lookup on an existing key restricted to the wrong locationType (row key, COLUMN)', { dataFilters: [{ developerMetadataLookup: { metadataKey: 'issue-428-row', locationType: 'COLUMN' } }], includeGridData: true });
  if (g8) observe('(g8) vs the unfiltered grid read', wholeGrid, g8, 'get_spreadsheet vs filtered');
  const emptyGrid = { gridRange: { sheetId: untouched, startRowIndex: 20, endRowIndex: 22, startColumnIndex: 5, endColumnIndex: 7 } };
  await probe('(g9)', 'a lone gridRange over cells that hold nothing (Untouched!F21:G22)', { dataFilters: [emptyGrid], includeGridData: true });
  await probe('(g10)', 'a lone A1 range over cells that hold nothing (Untouched!F21:G22)', { dataFilters: [{ a1Range: 'Untouched!F21:G22' }], includeGridData: true });
  await probe('(g11)', 'a non-matching lookup beside a gridRange over cells that hold nothing', { dataFilters: [absent, emptyGrid], includeGridData: true });
  await probe('(g12)', 'a lone gridRange on a sheetId that does not exist', { dataFilters: [{ gridRange: { sheetId: 987654321, startRowIndex: 0, endRowIndex: 1 } }], includeGridData: true });
  const g3Rest = await rest.spreadsheets.getByDataFilter({ spreadsheetId, requestBody: { dataFilters: [absent, absent2], includeGridData: true } });
  log('(g3) control: the same request as an unmasked REST read: sheets', json(g3Rest.data.sheets.map((sheet) => sheet.properties.title)), 'data blocks per sheet', json(g3Rest.data.sheets.map((sheet) => sheet.data?.length ?? 0)));

  // (h) Refusals.
  const two = await call(sheets, OP, { spreadsheetId, dataFilters: [{ a1Range: 'Data!A1', gridRange: { sheetId: data } }] });
  log('(h) a filter with two selectors ->', json(two.error ?? 'accepted'));
  check('(h) a two-selector filter is refused with the suite\'s own message', /exactly one of a1Range, gridRange, or developerMetadataLookup/.test(two.error ?? ''));
  const empty = await call(sheets, OP, { spreadsheetId, dataFilters: [] });
  log('(h) an empty dataFilters list ->', json(empty.error ?? 'accepted'));
  check('(h) an empty dataFilters list is refused', Boolean(empty.error));
  const comments = await call(sheets, OP, { spreadsheetId, dataFilters: [a1], commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' });
  log('(h) commentsViewMode ->', json(comments.error ?? 'accepted'));
  check('(h) commentsViewMode is refused as an unknown input', Boolean(comments.error));
  const banded = await call(sheets, OP, { spreadsheetId, dataFilters: [a1], excludeTablesInBandedRanges: true });
  log('(h) excludeTablesInBandedRanges ->', json(banded.error ?? 'accepted'));
  check('(h) excludeTablesInBandedRanges is refused as an unknown input', Boolean(banded.error));
  const missing = await call(sheets, OP, { spreadsheetId, dataFilters: [{ a1Range: 'Missing!A1' }], includeGridData: true });
  log('(h) an A1 range on a sheet that does not exist ->', json(missing.error ?? 'accepted'));
  check('(h) Google\'s rejection of an unparseable range surfaces as a tool error', Boolean(missing.error));

  // 4. Controls, direct REST: what Google itself does with the mask and the flag.
  const filters = [rowLookup, a1, grid];
  const unmasked = await rest.spreadsheets.getByDataFilter({ spreadsheetId, requestBody: { dataFilters: filters, includeGridData: true } });
  equal('control: the served grid read equals the projection of an unmasked REST read (the mask drops nothing the readout carries)', projectSpreadsheet(unmasked.data, false, true), d, 'unmasked REST projection vs served');
  const unmaskedPlain = await rest.spreadsheets.getByDataFilter({ spreadsheetId, requestBody: { dataFilters: filters } });
  equal('control: the served metadata read equals the projection of an unmasked REST read', projectSpreadsheet(unmaskedPlain.data, false, false), eOmitted, 'unmasked REST projection vs served');
  log('control: unmasked REST sheets', json(unmasked.data.sheets.map((sheet) => sheet.properties.title)), 'unmasked bytes', json(unmasked.data).length, 'served bytes', json(d).length);
  const flagOnly = await rest.spreadsheets.getByDataFilter({ spreadsheetId, fields: spreadsheetFields(false, false), requestBody: { dataFilters: filters, includeGridData: true } });
  check('control: REST includeGridData true under the metadata mask returns no cells (the mask overrides the flag)', !flagOnly.data.sheets.some((sheet) => 'data' in sheet));
  const maskOnly = await rest.spreadsheets.getByDataFilter({ spreadsheetId, fields: spreadsheetFields(false, true), requestBody: { dataFilters: filters, includeGridData: false } });
  log('control: observed: REST includeGridData false under the grid mask: data blocks per sheet', json(maskOnly.data.sheets.map((sheet) => sheet.data?.length ?? 0)));
  const rawChip = unmasked.data.sheets.find((sheet) => sheet.properties.title === 'Data').data.find((block) => !block.startRow).rowData[1].values[0].dataValidation;
  log('control: REST unmasked Data!A2 dataValidation', json(rawChip));
  check('control: the unmasked REST validation rule equals the projected rule', isDeepStrictEqual(rawChip, chip?.dataValidation));
} catch (error) {
  failures += 1;
  log('FAIL aborted:', error instanceof Error ? error.message : String(error));
} finally {
  // 5. Teardown: delete the disposable spreadsheet and confirm it gone.
  if (spreadsheetId) {
    const deleted = await call(drive, 'delete_file', { fileId: spreadsheetId });
    log('teardown delete_file', spreadsheetId, '->', json(deleted.error ?? deleted.data));
    await sleep(5000);
    const gone = await call(drive, 'get_file_metadata', { fileId: spreadsheetId });
    log('teardown get_file_metadata ->', json(gone.error ?? gone.data));
    check('teardown: the disposable spreadsheet is gone', Boolean(gone.error) && /not found|404/i.test(gone.error));
  }
  await Promise.all([sheets.close(), drive.close()]);
}
log(failures === 0 ? 'RESULT PASS' : `RESULT FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
