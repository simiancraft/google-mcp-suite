// Live pass for get_spreadsheet ranges and grid data (issue 427).
//
// Usage: node live.mjs <after-checkout> <before-checkout>
//
// <after-checkout> is a built checkout of the change under proof; <before-checkout>
// is a built checkout of its base. Both stdio Sheets servers are started bound to
// the test account (GOOGLE_MCP_ACCOUNT=agents) and driven over MCP tools/call.
// The pass is pairwise: it creates one disposable spreadsheet, reads it, and
// deletes it through Drive, so the account ends in the state it was found.
//
// Two steps run outside the served surface and say so in the transcript: the chip
// dropdown antecedent (the served set_data_validation has no chip fields) and two
// raw REST reads used as controls.
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

const [after, before] = process.argv.slice(2);
const sdk = `${after}/node_modules/@modelcontextprotocol/sdk/dist/esm/client`;
const { Client } = await import(`${sdk}/index.js`);
const { StdioClientTransport } = await import(`${sdk}/stdio.js`);
const { schema } = await import(`${after}/dist/sheets/methods/get_spreadsheet/schema.js`);
const { spreadsheetFields } = await import(`${after}/dist/sheets/lib/spreadsheet.js`);
const { authorizedClient } = await import(`${after}/dist/auth/oauth.js`);
const { sheets: sheetsApi } = await import(`${after}/node_modules/@googleapis/sheets/build/index.js`);

const head = (root) => execFileSync('git', ['-C', root, 'rev-parse', 'HEAD']).toString().trim();
// Email addresses (protected-range editor lists) are account identity; the transcript is stored publicly.
const log = (...parts) => console.log(parts.join(' ').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<redacted-email>'));
const json = (value) => JSON.stringify(value);

// Comment authors are account identity; the transcript is stored publicly.
function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) =>
        key === 'author' && inner && typeof inner === 'object'
          ? [key, { ...inner, ...(inner.user && { user: '<redacted>' }), ...(inner.displayName && { displayName: '<redacted>' }) }]
          : [key, redact(inner)],
      ),
    );
  }
  return value;
}

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures += 1;
  log(ok ? 'PASS' : 'FAIL', name, detail);
}

async function connect(root, service) {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [`${root}/dist/${service}/index.js`],
    env: { ...process.env, GOOGLE_MCP_ACCOUNT: 'agents' },
  });
  const client = new Client({ name: 'issue-427-live', version: '0' });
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

log(new Date().toISOString(), 'after', head(after), 'before', head(before), 'account agents (test account)');

const afterSheets = await connect(after, 'sheets');
const beforeSheets = await connect(before, 'sheets');
const drive = await connect(after, 'drive');
const rest = sheetsApi({ version: 'v4', auth: await authorizedClient('agents') });

let spreadsheetId;
try {
  // 1. The wire schema.
  const afterTools = (await afterSheets.listTools()).tools;
  const beforeTools = (await beforeSheets.listTools()).tools;
  const afterInput = afterTools.find((tool) => tool.name === 'get_spreadsheet').inputSchema;
  const beforeInput = beforeTools.find((tool) => tool.name === 'get_spreadsheet').inputSchema;
  log('tools/list after: count', afterTools.length, 'get_spreadsheet inputs', json(Object.keys(afterInput.properties)));
  log('tools/list after: ranges', json(afterInput.properties.ranges));
  log('tools/list after: includeGridData', json(afterInput.properties.includeGridData));
  log('tools/list before: count', beforeTools.length, 'get_spreadsheet inputs', json(Object.keys(beforeInput.properties)));
  check('after serves 81 Sheets operations, same as before', afterTools.length === 81 && beforeTools.length === 81);
  check('after get_spreadsheet takes spreadsheetId, ranges, includeGridData, commentsViewMode', isDeepStrictEqual(Object.keys(afterInput.properties), ['spreadsheetId', 'ranges', 'includeGridData', 'commentsViewMode']));
  check('only spreadsheetId is required', isDeepStrictEqual(afterInput.required, ['spreadsheetId']));

  // 2. The fixture, through the served surface unless noted.
  const title = `issue-427 live proof (disposable) ${new Date().toISOString()}`;
  const created = await must(afterSheets, 'fixture', 'create_spreadsheet', { title, sheets: [{ title: 'Data' }, { title: 'Other' }, { title: 'Untouched' }] });
  spreadsheetId = created.spreadsheetId;
  const [data, other, untouched] = created.sheets.map((sheet) => sheet.sheetId);
  log('fixture created', spreadsheetId, 'sheetIds', json({ data, other, untouched }));

  const write = (range, values) => must(afterSheets, 'fixture', 'update_values', { spreadsheetId, range, valueInputOption: 'USER_ENTERED', values });
  await write('Data!A1:B3', [['Status', 'Total'], ['Open', '=1/0'], ['Done', 42]]);
  await write('Data!D10:E11', [['x', '=NOPE()'], [true, 'tail']]);
  await write('Other!B2:C3', [['other-1', 2.5], ['other-2', '=B2&"!"']]);
  await write('Untouched!A1', [['never requested']]);
  await must(afterSheets, 'fixture', 'update_cells', { spreadsheetId, start: { sheetId: data, rowIndex: 0, columnIndex: 0 }, rows: [{ values: [{ note: 'header note' }] }] });
  await must(afterSheets, 'fixture', 'add_named_range', { spreadsheetId, name: 'proof_range', range: { sheetId: data, startRowIndex: 0, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 2 } });
  await must(afterSheets, 'fixture', 'merge_cells', { spreadsheetId, mergeType: 'MERGE_ALL', range: { sheetId: other, startRowIndex: 0, endRowIndex: 2, startColumnIndex: 4, endColumnIndex: 6 } });
  await must(afterSheets, 'fixture', 'set_basic_filter', { spreadsheetId, filter: { range: { sheetId: other, startRowIndex: 1, endRowIndex: 3, startColumnIndex: 1, endColumnIndex: 3 } } });
  await must(afterSheets, 'fixture', 'add_filter_view', { spreadsheetId, filter: { title: 'proof view', range: { sheetId: data, startRowIndex: 0, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 2 } } });
  await must(afterSheets, 'fixture', 'add_protected_range', { spreadsheetId, description: 'proof protection', warningOnly: true, range: { sheetId: other, startRowIndex: 5, endRowIndex: 6, startColumnIndex: 0, endColumnIndex: 1 } });
  await must(afterSheets, 'fixture', 'add_conditional_format_rule', { spreadsheetId, rule: { ranges: [{ sheetId: data, startRowIndex: 1, endRowIndex: 3, startColumnIndex: 1, endColumnIndex: 2 }], booleanRule: { condition: { type: 'NUMBER_GREATER', values: [{ userEnteredValue: '10' }] }, format: { backgroundColorStyle: { rgbColor: { red: 1, green: 0.9, blue: 0.9 } } } } } });
  await must(afterSheets, 'fixture', 'add_banding', { spreadsheetId, range: { sheetId: other, startRowIndex: 9, endRowIndex: 13, startColumnIndex: 7, endColumnIndex: 9 }, rowProperties: { firstBandColorStyle: { rgbColor: { red: 1, green: 1, blue: 1 } }, secondBandColorStyle: { rgbColor: { red: 0.9, green: 0.9, blue: 0.9 } } } });
  await must(afterSheets, 'fixture', 'add_dimension_group', { spreadsheetId, range: { sheetId: other, dimension: 'ROWS', startIndex: 15, endIndex: 18 } });
  await must(afterSheets, 'fixture', 'add_dimension_group', { spreadsheetId, range: { sheetId: other, dimension: 'COLUMNS', startIndex: 10, endIndex: 12 } });
  await must(afterSheets, 'fixture', 'add_slicer', { spreadsheetId, spec: { title: 'proof slicer', dataRange: { sheetId: data, startRowIndex: 0, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 2 }, columnIndex: 0 }, position: { overlayPosition: { anchorCell: { sheetId: data, rowIndex: 14, columnIndex: 0 } } } });
  await must(afterSheets, 'fixture', 'insert_comment', { spreadsheetId, coordinate: { sheetId: data, rowIndex: 1, columnIndex: 1 }, content: 'issue-427 proof comment' });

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

  // 3. Reads through the served surface of the change under proof.
  async function read(label, args) {
    const result = await must(afterSheets, label, 'get_spreadsheet', { spreadsheetId, ...args });
    const parsed = schema.output.safeParse(result);
    check(`${label} parses through schema.output with nothing stripped`, parsed.success && isDeepStrictEqual(parsed.data, result));
    return result;
  }
  const hasData = (result) => result.sheets.some((sheet) => 'data' in sheet);
  const hasComments = (result) => 'comments' in result || result.sheets.some((sheet) => 'commentAnchors' in sheet);
  const titles = (result) => result.sheets.map((sheet) => sheet.title);
  const sheetNamed = (result, name) => result.sheets.find((sheet) => sheet.title === name);

  const a = await read('(a)', {});
  log('(a) response', json(a));
  check('(a) default read returns all three sheets, no data, no comments', isDeepStrictEqual(titles(a), ['Data', 'Other', 'Untouched']) && !hasData(a) && !hasComments(a));
  check('(a) default read carries every fixture collection', Boolean(
    a.namedRanges?.length === 1 && sheetNamed(a, 'Other').merges?.length === 1 && sheetNamed(a, 'Other').basicFilter &&
    sheetNamed(a, 'Data').filterViews?.length === 1 && sheetNamed(a, 'Other').protectedRanges?.length === 1 &&
    sheetNamed(a, 'Data').conditionalFormats?.length === 1 && sheetNamed(a, 'Other').bandedRanges?.length === 1 &&
    sheetNamed(a, 'Other').rowGroups?.length === 1 && sheetNamed(a, 'Other').columnGroups?.length === 1 &&
    sheetNamed(a, 'Data').slicers?.length === 1,
  ));

  const b = await read('(b)', { includeGridData: false });
  check('(b) includeGridData false equals the default read', isDeepStrictEqual(b, a));
  const b2 = await read('(b2)', { includeGridData: false, ranges: ['Data!A1:B3'] });
  log('(b2) sheets', json(titles(b2)), 'data present', hasData(b2));
  check('(b2) includeGridData false with ranges returns no data', !hasData(b2));

  const ranges = ['Data!D10:E11', 'Data!A1:B3', 'Other!B2:C3'];
  const c = await read('(c)', { includeGridData: true, ranges });
  log('(c) response', json(c));
  const cData = sheetNamed(c, 'Data')?.data ?? [];
  const cOther = sheetNamed(c, 'Other')?.data ?? [];
  log('(c) sheets', json(titles(c)), 'Data blocks', json(cData.map(position)), 'Other blocks', json(cOther.map(position)));
  check('(c) Data returns one block per requested range, in request order, at [9,3] then [0,0]', isDeepStrictEqual(cData.map(position), [[9, 3], [0, 0]]));
  check('(c) Other returns one block at [1,1]', isDeepStrictEqual(cOther.map(position), [[1, 1]]));
  check('(c) block sizes match the ranges', isDeepStrictEqual([...cData, ...cOther].map(dims), [[2, 2], [3, 2], [2, 2]]));
  check('(c) the sheet outside every range is not returned', isDeepStrictEqual(titles(c), ['Data', 'Other']));
  check('(c) comments stay out', !hasComments(c));
  const header = cell(cData[1], 0, 0);
  const chip = cell(cData[1], 1, 0);
  const divide = cell(cData[1], 1, 1);
  const name = cell(cData[0], 0, 1);
  const concat = cell(cOther[0], 1, 1);
  log('(c) Data!A1', json(header));
  log('(c) Data!A2', json(chip));
  log('(c) Data!B2', json(divide));
  log('(c) Data!E10', json(name));
  log('(c) Other!C3', json(concat));
  check('(c) Data!A1 carries the note and its value', header?.note === 'header note' && header?.userEnteredValue?.stringValue === 'Status' && header?.formattedValue === 'Status');
  check('(c) Data!A2 carries the chip dropdown rule', isDeepStrictEqual(chip?.dataValidation, {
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
  }), json(chip?.dataValidation));
  check('(c) Data!B2 carries the formula and a DIVIDE_BY_ZERO error', divide?.userEnteredValue?.formulaValue === '=1/0' && divide?.effectiveValue?.errorValue?.type === 'DIVIDE_BY_ZERO');
  check('(c) Data!E10 carries a NAME error', name?.userEnteredValue?.formulaValue === '=NOPE()' && name?.effectiveValue?.errorValue?.type === 'NAME');
  check('(c) Other!C3 carries entered formula and effective string', concat?.userEnteredValue?.formulaValue === '=B2&"!"' && concat?.effectiveValue?.stringValue === 'other-1!');
  // How a ranges read differs from the default read, sheet by sheet (data aside).
  function drift(result) {
    return result.sheets.flatMap((sheet) => {
      const base = sheetNamed(a, sheet.title);
      const keys = [...new Set([...Object.keys(base), ...Object.keys(sheet)])].filter((key) => key !== 'data' && key !== 'commentAnchors');
      return keys.filter((key) => !isDeepStrictEqual(base[key], sheet[key])).map((key) => `${sheet.title}.${key}: default ${json(base[key])} -> ranged ${json(sheet[key])}`);
    });
  }
  const { sheets: _cSheets, ...cTop } = c;
  const { sheets: _aSheets, ...aTop } = a;
  check('(c) spreadsheet-level metadata and named ranges equal the default read', isDeepStrictEqual(cTop, aTop));
  check('(c) sheet properties of the returned sheets equal the default read', c.sheets.every((sheet) => ['sheetId', 'title', 'index', 'sheetType', 'gridProperties'].every((key) => isDeepStrictEqual(sheet[key], sheetNamed(a, sheet.title)[key]))));
  for (const line of drift(c)) log('(c) observed: ranges trim a sheet collection:', line);

  const d = await read('(d)', { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' });
  log('(d) comments', json(redact(d.comments)), 'Data anchors', json(sheetNamed(d, 'Data').commentAnchors));
  const anchor = sheetNamed(d, 'Data').commentAnchors?.[0];
  check('(d) comments alone: one thread anchored at Data!B2, no data', d.comments?.length === 1 && d.comments[0].headPost?.content === 'issue-427 proof comment' && d.comments[0].anchorId === anchor?.anchorId &&
    isDeepStrictEqual(anchor?.range, { sheetId: data, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 1, endColumnIndex: 2 }) && !hasData(d));
  const dStripped = { ...d, sheets: d.sheets.map(({ commentAnchors: _anchors, ...rest }) => rest) };
  delete dStripped.comments;
  check('(d) metadata and sheet collections equal the default read', isDeepStrictEqual(dStripped, a));

  const e = await read('(e)', { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED', includeGridData: true, ranges: ['Data!A1:B3'] });
  log('(e) response', json(redact(e)));
  const eData = sheetNamed(e, 'Data');
  check('(e) comments with grid: the thread, its anchor, and one block at [0,0]', isDeepStrictEqual(e.comments, d.comments) && isDeepStrictEqual(eData.commentAnchors, sheetNamed(d, 'Data').commentAnchors) &&
    isDeepStrictEqual(eData.data.map(position), [[0, 0]]) && isDeepStrictEqual(eData.data[0], cData[1]));

  const f = await read('(f)', { ranges: ['Other!B2:C3'] });
  log('(f) sheets returned for ranges without grid data', json(titles(f)));
  check('(f) ranges without grid data returns only the intersecting sheet, no data', isDeepStrictEqual(titles(f), ['Other']) && !hasData(f));
  for (const line of drift(f)) log('(f) observed: ranges trim a sheet collection:', line);
  check('(f) collections inside the range survive: the basic filter on Other!B2:C3', isDeepStrictEqual(f.sheets[0].basicFilter, sheetNamed(a, 'Other').basicFilter));

  const e2 = await read('(e2)', { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED', ranges: ['Other!B2:C3'] });
  log('(e2) observed: comments with a range that excludes the commented cell: sheets', json(titles(e2)), 'threads', e2.comments.length, 'anchors', json(e2.sheets.map((sheet) => sheet.commentAnchors)));

  // The grid flag never changes anything but data: same ranges, grid omitted, false, and true.
  const strip = (result) => ({ ...result, sheets: result.sheets.map(({ data: _data, ...rest }) => rest) });
  const hOmitted = await read('(h1)', { ranges });
  const hFalse = await read('(h2)', { ranges, includeGridData: false });
  check('(h) same ranges: grid omitted, false, and true return identical metadata and sheet collections', !hasData(hOmitted) && isDeepStrictEqual(hFalse, hOmitted) && isDeepStrictEqual(strip(c), hOmitted));
  const hComments = await read('(h3)', { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED', ranges: ['Data!A1:B3'] });
  check('(h) same range with comments: grid omitted and true return identical threads, anchors, and metadata', !hasData(hComments) && hComments.comments.length === 1 && isDeepStrictEqual(strip(e), hComments));

  const missing = await call(afterSheets, 'get_spreadsheet', { spreadsheetId, includeGridData: true, ranges: ['Missing!A1'] });
  log('(i) get_spreadsheet with a range on a sheet that does not exist ->', json(missing.error ?? 'accepted'));
  check('(i) an unparseable range surfaces Google\'s error as a tool error', Boolean(missing.error));
  const empty = await read('(j)', { ranges: [] });
  check('(j) an empty ranges array reads like the default', isDeepStrictEqual(empty, a));

  const g = await read('(g)', { includeGridData: true });
  log('(g) whole-grid read: blocks per sheet', json(g.sheets.map((sheet) => ({ title: sheet.title, blocks: sheet.data.map((block) => ({ at: position(block), rowsByColumns: dims(block) })) }))), 'response bytes', json(g).length);
  check('(g) grid without ranges returns one block per sheet at [0,0]', g.sheets.length === 3 && g.sheets.every((sheet) => isDeepStrictEqual(sheet.data.map(position), [[0, 0]])));

  const gStripped = { ...g, sheets: g.sheets.map(({ data: _data, ...rest }) => rest) };
  check('(g) grid without ranges: metadata and every sheet collection equal the default read', isDeepStrictEqual(gStripped, a));
  check('(g) the whole-grid block holds the same cells as the ranged read', isDeepStrictEqual(cell(sheetNamed(g, 'Data').data[0], 1, 0), chip) && isDeepStrictEqual(cell(sheetNamed(g, 'Data').data[0], 9, 4), name));

  // 4. Regression: the same reads through the base build, which sends no fields mask.
  const beforeA = await must(beforeSheets, 'base (a)', 'get_spreadsheet', { spreadsheetId });
  check('base default read (no fields mask) equals the masked default read', isDeepStrictEqual(beforeA, a));
  const beforeD = await must(beforeSheets, 'base (d)', 'get_spreadsheet', { spreadsheetId, commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' });
  check('base comments read (no fields mask) equals the masked comments read', isDeepStrictEqual(beforeD, d));
  const beforeGrid = await call(beforeSheets, 'get_spreadsheet', { spreadsheetId, includeGridData: true });
  log('base get_spreadsheet', json({ spreadsheetId, includeGridData: true }), '->', json(beforeGrid.error ?? 'accepted'));
  check('base rejects includeGridData as an unknown input', Boolean(beforeGrid.error));

  // 5. Controls, direct REST: what Google itself does with the flag and the mask.
  const flagOnly = await rest.spreadsheets.get({ spreadsheetId, includeGridData: true, ranges: ['Data!A1:B3'], fields: spreadsheetFields() });
  check('control: REST includeGridData true under the metadata mask returns no cells (the mask overrides the flag)', !flagOnly.data.sheets.some((sheet) => 'data' in sheet));
  const maskOnly = await rest.spreadsheets.get({ spreadsheetId, includeGridData: false, ranges: ['Data!A1:B3'], fields: spreadsheetFields(false, true) });
  log('control: REST includeGridData false under the grid mask: data blocks', json(maskOnly.data.sheets.map((sheet) => sheet.data?.length ?? 0)));
  const raw = await rest.spreadsheets.get({ spreadsheetId, includeGridData: true, ranges: ['Data!A2'] });
  log('control: REST unmasked Data!A2 dataValidation', json(raw.data.sheets[0].data[0].rowData[0].values[0].dataValidation));
  check('control: unmasked REST validation rule equals the projected rule', isDeepStrictEqual(raw.data.sheets[0].data[0].rowData[0].values[0].dataValidation, chip?.dataValidation));
  // Is the trimming under ranges Google's, or the mask's? The same reads with no fields mask.
  const rawRanged = await rest.spreadsheets.get({ spreadsheetId, ranges: ['Other!B2:C3'], commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' });
  const rawOther = rawRanged.data.sheets[0];
  log('control: REST unmasked ranges Other!B2:C3 with comments: sheets', json(rawRanged.data.sheets.map((sheet) => sheet.properties.title)), 'threads', (rawRanged.data.comments ?? []).length, 'merges', (rawOther.merges ?? []).length, 'protectedRanges', (rawOther.protectedRanges ?? []).length, 'bandedRanges', (rawOther.bandedRanges ?? []).length, 'basicFilter', Boolean(rawOther.basicFilter), 'rowGroups', (rawOther.rowGroups ?? []).length, 'columnGroups', (rawOther.columnGroups ?? []).length);
  check('control: unmasked REST trims the same sheets, collections, and comment threads under ranges', rawRanged.data.sheets.length === 1 && !rawOther.merges && !rawOther.protectedRanges && !rawOther.bandedRanges && Boolean(rawOther.basicFilter) && (rawRanged.data.comments ?? []).length === 0);
} catch (error) {
  failures += 1;
  log('FAIL aborted:', error instanceof Error ? error.message : String(error));
} finally {
  // 6. Teardown: delete the disposable spreadsheet and confirm it gone.
  if (spreadsheetId) {
    const deleted = await call(drive, 'delete_file', { fileId: spreadsheetId });
    log('teardown delete_file', spreadsheetId, '->', json(deleted.error ?? deleted.data));
    await sleep(5000);
    const gone = await call(drive, 'get_file_metadata', { fileId: spreadsheetId });
    log('teardown get_file_metadata ->', json(gone.error ?? gone.data));
    check('teardown: the disposable spreadsheet is gone', Boolean(gone.error) && /not found|404/i.test(gone.error));
  }
  await Promise.all([afterSheets.close(), beforeSheets.close(), drive.close()]);
}
log(failures === 0 ? 'RESULT PASS' : `RESULT FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
