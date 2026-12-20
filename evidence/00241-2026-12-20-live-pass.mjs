// Live pass through the built stdio servers on two disposable spreadsheets (a dedicated test
// account only). An MCP client speaks to `node <checkout>/dist/sheets/index.js` at the head and
// at the base; everything is a tools/call on the served surface. Both spreadsheets are created by
// the pass (create_spreadsheet) and permanently deleted by it at the end (the built Drive server's
// delete_file, then reads through Drive and Sheets that must fail). It logs no header, token, or
// account address.
// Run: GOOGLE_MCP_ACCOUNT=<test account label> node live-pass.mjs <head checkout> <base checkout>
// Both checkouts must be built (`bun run build`).
import { execFileSync } from 'node:child_process';
const [head, base] = process.argv.slice(2);
if (!head || !base || !process.env.GOOGLE_MCP_ACCOUNT) throw new Error('usage: GOOGLE_MCP_ACCOUNT=<label> node live-pass.mjs <head> <base>');
const { Client } = await import(`${head}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${head}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const { default: Ajv2020 } = await import(`${head}/node_modules/ajv/dist/2020.js`);
const Ajv = Ajv2020.default ?? Ajv2020;
const say = (s) => console.log(s);
const j = (v) => JSON.stringify(v);
const canon = (value) => JSON.stringify(value, (_key, v) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
const commit = (checkout) => execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim();
async function connect(checkout, service) {
  const transport = new StdioClientTransport({ command: 'node', args: [`${checkout}/dist/${service}/index.js`], env: process.env, stderr: 'pipe' });
  const client = new Client({ name: 'live-pass', version: '0' }, { capabilities: {} });
  await client.connect(transport);
  return client;
}
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  say(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
};

const sheets = await connect(head, 'sheets');
const before = await connect(base, 'sheets');
say('# Live pass: insert_dimension, rest_insert_dimension, copy_sheet_to_another_spreadsheet, and copy_sheet through the built Sheets stdio server');
say(`captured: ${new Date().toISOString()}; head ${commit(head)}; base ${commit(base)}; account: the dedicated test account; transport: MCP over stdio to node dist/sheets/index.js`);
const listed = (await sheets.listTools()).tools;
const listedBase = (await before.listTools()).tools;
say(`head tools/list: ${listed.length} entries; base tools/list: ${listedBase.length} entries`);
const ajv = new Ajv({ strict: false });
const validators = new Map(listed.filter((t) => t.outputSchema).map((t) => [t.name, ajv.compile(t.outputSchema)]));

let n = 0;
// One tools/call, printed whole. For a head call that succeeds, the result is checked against the
// outputSchema the head listed for that name.
async function call(label, name, args, client = sheets) {
  const side = client === sheets ? 'head' : 'base';
  const out = await client.callTool({ name, arguments: args });
  say(`\n### ${++n}. ${label}`);
  say(`tools/call ${name} (${side})`);
  say(`arguments: ${j(args)}`);
  if (out.isError) say(`result: isError true, content ${j(out.content)}`);
  else {
    say(`result: structuredContent ${j(out.structuredContent)}`);
    if (side === 'head') {
      const validate = validators.get(name);
      const ok = validate(out.structuredContent);
      check(`the result conforms to the listed outputSchema of ${name}`, ok, ok ? '' : j(validate.errors));
    }
  }
  return out;
}
const refused = (out, word) => out.isError === true && j(out.content).includes(word);
// Reads used to observe state; not printed call by call.
async function tabs(id) {
  const out = await sheets.callTool({ name: 'get_spreadsheet', arguments: { spreadsheetId: id } });
  if (out.isError) throw new Error(`get_spreadsheet failed: ${j(out.content)}`);
  return out.structuredContent.sheets.map((s) => ({ sheetId: s.sheetId, title: s.title, index: s.index, rowCount: s.gridProperties?.rowCount, columnCount: s.gridProperties?.columnCount }));
}
async function values(id, range) {
  const out = await sheets.callTool({ name: 'get_values', arguments: { spreadsheetId: id, range } });
  if (out.isError) return `isError ${j(out.content)}`;
  return out.structuredContent.values ?? [];
}
// Whether the first cell of each row in a one-column range is bold, as entered.
async function bold(id, range) {
  const out = await sheets.callTool({ name: 'get_spreadsheet', arguments: { spreadsheetId: id, includeGridData: true, ranges: [range] } });
  if (out.isError) return `isError ${j(out.content)}`;
  const rows = out.structuredContent?.sheets?.[0]?.data?.[0]?.rowData ?? [];
  return rows.map((row) => row.values?.[0]?.userEnteredFormat?.textFormat?.bold === true);
}
async function create(title) {
  const out = await sheets.callTool({ name: 'create_spreadsheet', arguments: { title } });
  const id = out.structuredContent?.spreadsheetId;
  if (!id) throw new Error(`create_spreadsheet failed: ${j(out.content)}`);
  say(`created disposable spreadsheet ${id} "${title}" (create_spreadsheet)`);
  return id;
}

const made = [];
try {
  const src = await create('proof-241 disposable source');
  made.push(src);
  const dst = await create('proof-241 disposable destination');
  made.push(dst);
  const [tab] = await tabs(src);
  say(`source sheet at the start: ${j(tab)}; destination sheets at the start: ${j(await tabs(dst))}`);
  const sheetId = tab.sheetId;
  const seed = [['r1', 'x'], ['r2', 'x'], ['r3', 'x'], ['r4', 'x'], ['r5', 'x']];
  const seeded = await sheets.callTool({ name: 'update_values', arguments: { spreadsheetId: src, range: 'Sheet1!A1:B5', values: seed } });
  if (seeded.isError) throw new Error(`seed failed: ${j(seeded.content)}`);
  say(`seeded Sheet1!A1:B5 of the source with ${j(seed)} (update_values)`);
  let rows = tab.rowCount;
  let columns = tab.columnCount;
  const size = async () => { const [t] = await tabs(src); return { rows: t.rowCount, columns: t.columnCount }; };

  say('\n## A. insert_dimension inserts rows');
  const a1 = await call('two rows before the third (startIndex 2, endIndex 4)', 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'ROWS', startIndex: 2, endIndex: 4 });
  say(`content keys: ${j(Object.keys(a1.structuredContent?.content ?? {}))}`);
  const insertContent = a1.structuredContent?.content ?? {};
  check('content carries the spreadsheet ID and one empty reply', insertContent.spreadsheetId === src && j(insertContent.replies) === j([{}]));
  say(`members of content beyond spreadsheetId and replies: ${j(Object.fromEntries(Object.entries(insertContent).filter(([k]) => !['spreadsheetId', 'replies'].includes(k))))}`);
  const raw = await call('the same kind of request through the raw batch tool, for its content (one row at index 0)', 'update_spreadsheet', { spreadsheetId: src, requests: [{ insertDimension: { range: { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 } } }] });
  check('insert_dimension returns the content update_spreadsheet returns for an insertDimension request', canon(raw.structuredContent) === canon(a1.structuredContent));
  const undo = await sheets.callTool({ name: 'delete_dimension', arguments: { spreadsheetId: src, range: { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 } } });
  if (undo.isError) throw new Error(`delete_dimension failed: ${j(undo.content)}`);
  say('removed the row the raw call inserted (delete_dimension, row index 0)');
  check('content has no status key (REST sends none)', !('status' in (a1.structuredContent?.content ?? {})));
  let now = await size();
  check('the sheet has two more rows and the same columns', now.rows === rows + 2 && now.columns === columns, j(now));
  rows = now.rows;
  let colA = await values(src, 'Sheet1!A1:A7');
  say(`Sheet1!A1:A7 afterwards (get_values): ${j(colA)}`);
  check('rows 3 and 4 are empty and r3 to r5 moved down by two', j(colA) === j([['r1'], ['r2'], [], [], ['r3'], ['r4'], ['r5']]));

  say('\n## B. insert_dimension inserts a column at the first index of sheet 0');
  const b1 = await call('one column at index 0 (startIndex 0, endIndex 1)', 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: 1 });
  check('content carries the spreadsheet ID and one empty reply', b1.structuredContent?.content?.spreadsheetId === src && j(b1.structuredContent?.content?.replies) === j([{}]));
  now = await size();
  check('the sheet has one more column and the same rows', now.columns === columns + 1 && now.rows === rows, j(now));
  columns = now.columns;
  const firstRow = await values(src, 'Sheet1!A1:C1');
  say(`Sheet1!A1:C1 afterwards: ${j(firstRow)}`);
  check('column A is empty and the data moved right by one', j(firstRow) === j([['', 'r1', 'x']]));

  say('\n## C. The far boundary: an insert at the row count, and one past it (observations of Google, forwarded as sent)');
  const c1 = await call(`one row at startIndex ${rows}, the row count (after the last row)`, 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'ROWS', startIndex: rows, endIndex: rows + 1 });
  now = await size();
  check(c1.isError ? 'Google refused it as a tool error and the row count is unchanged' : 'Google accepted it and the sheet has one more row', c1.isError ? now.rows === rows : now.rows === rows + 1, j(now));
  rows = now.rows;
  const c2 = await call(`one row at startIndex ${rows + 5}, past the row count`, 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'ROWS', startIndex: rows + 5, endIndex: rows + 6 });
  now = await size();
  check(c2.isError ? 'Google refused it as a tool error and the row count is unchanged' : 'Google accepted it and the sheet has one more row', c2.isError ? now.rows === rows : now.rows === rows + 1, j(now));
  rows = now.rows;

  const c3 = await call(`one row at startIndex ${rows}, the row count, with inheritFromBefore true`, 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'ROWS', startIndex: rows, endIndex: rows + 1, inheritFromBefore: true });
  now = await size();
  check(c3.isError ? 'Google refused it as a tool error and the row count is unchanged' : 'Google accepted it and the sheet has one more row', c3.isError ? now.rows === rows : now.rows === rows + 1, j(now));
  rows = now.rows;
  const c4 = await call(`one column at startIndex ${columns}, the column count, with inheritFromBefore true`, 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'COLUMNS', startIndex: columns, endIndex: columns + 1, inheritFromBefore: true });
  now = await size();
  check(c4.isError ? 'Google refused it as a tool error and the column count is unchanged' : 'Google accepted it and the sheet has one more column', c4.isError ? now.columns === columns : now.columns === columns + 1, j(now));
  columns = now.columns;

  say('\n## D. inheritFromBefore reaches Google: the row holding r2 is made bold, then a row is inserted above it each way');
  const boldRow = await sheets.callTool({ name: 'update_spreadsheet', arguments: { spreadsheetId: src, requests: [{ repeatCell: { range: { sheetId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 3 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } }] } });
  if (boldRow.isError) throw new Error(`repeatCell failed: ${j(boldRow.content)}`);
  say(`row index 1 (r2) made bold (update_spreadsheet, repeatCell); bold by row, B1:B3: ${j(await bold(src, 'Sheet1!B1:B3'))}`);
  await call('one row at index 1 with inheritFromBefore false: properties come from the row after (bold)', 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'ROWS', startIndex: 1, endIndex: 2, inheritFromBefore: false });
  let flags = await bold(src, 'Sheet1!B1:B3');
  say(`bold by row, B1:B3 (row 1, the new row, r2): ${j(flags)}`);
  check('the new row is bold, as the row after it is', j(flags) === j([false, true, true]));
  await call('one row at index 1 with inheritFromBefore true: properties come from the row before (not bold)', 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'ROWS', startIndex: 1, endIndex: 2, inheritFromBefore: true });
  flags = await bold(src, 'Sheet1!B1:B4');
  say(`bold by row, B1:B4 (row 1, the new row, the earlier new row, r2): ${j(flags)}`);
  check('the new row is not bold, as the row before it is not', j(flags) === j([false, false, true, true]));
  now = await size();
  check('two more rows', now.rows === rows + 2, j(now));
  rows = now.rows;

  say('\n## E. Calls this server refuses before a request is sent; the sheet must not change');
  const stateBefore = j([await size(), await values(src, 'Sheet1!A1:C12')]);
  const range = { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 };
  const e1 = await call('the former contract: the span as a range object', 'insert_dimension', { spreadsheetId: src, range });
  check('refused, naming range', refused(e1, 'range'));
  const e2 = await call('an empty span (startIndex 3, endIndex 3)', 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'ROWS', startIndex: 3, endIndex: 3 });
  check('refused: endIndex must be greater than startIndex', refused(e2, 'endIndex must be greater than startIndex'));
  const e3 = await call('a reversed span (startIndex 4, endIndex 2)', 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'COLUMNS', startIndex: 4, endIndex: 2 });
  check('refused: endIndex must be greater than startIndex', refused(e3, 'endIndex must be greater than startIndex'));
  const e4 = await call('inheritFromBefore true at startIndex 0', 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1, inheritFromBefore: true });
  check('refused: there is no dimension before the first', refused(e4, 'inheritFromBefore cannot be true when startIndex is 0'));
  const e5 = await call('dimension DIMENSION_UNSPECIFIED', 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'DIMENSION_UNSPECIFIED', startIndex: 0, endIndex: 1 });
  check('refused, naming dimension', refused(e5, 'dimension'));
  const e6 = await call('a negative startIndex', 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'ROWS', startIndex: -1, endIndex: 1 });
  check('refused, naming startIndex', refused(e6, 'startIndex'));
  const e7 = await call('no endIndex', 'insert_dimension', { spreadsheetId: src, sheetId, dimension: 'ROWS', startIndex: 0 });
  check('refused, naming endIndex', refused(e7, 'endIndex'));
  const e8 = await call('the tool\'s flat arguments sent to rest_insert_dimension', 'rest_insert_dimension', { spreadsheetId: src, ...range });
  check('refused, naming an argument the method does not take', e8.isError === true && /sheetId|dimension|startIndex|endIndex|range/.test(j(e8.content)));
  check('the row count, the column count, and the cells are as they were', j([await size(), await values(src, 'Sheet1!A1:C12')]) === stateBefore, stateBefore);

  say('\n## F. Errors from Google arrive as tool errors');
  const f1 = await call('a sheetId the spreadsheet does not have', 'insert_dimension', { spreadsheetId: src, sheetId: 999999, dimension: 'ROWS', startIndex: 0, endIndex: 1 });
  check('isError true', f1.isError === true);
  const f2 = await call('a spreadsheet ID that does not exist', 'insert_dimension', { spreadsheetId: 'proof-241-no-such-spreadsheet', sheetId: 0, dimension: 'ROWS', startIndex: 0, endIndex: 1 });
  check('isError true', f2.isError === true);

  say('\n## F2. What Google\'s REST endpoint says to the calls insert_dimension refuses itself (the same requests sent raw through update_spreadsheet)');
  const rawInsert = async (label, insertDimension) => {
    const out = await call(label, 'update_spreadsheet', { spreadsheetId: src, requests: [{ insertDimension }] });
    const after = await size();
    say(`${out.isError ? 'Google refused it' : 'Google ACCEPTED it'}; rows ${rows} to ${after.rows}, columns ${columns} to ${after.columns}`);
    rows = after.rows;
    columns = after.columns;
    return out;
  };
  const r1 = await rawInsert('an empty span (startIndex 3, endIndex 3)', { range: { sheetId, dimension: 'ROWS', startIndex: 3, endIndex: 3 } });
  const r2 = await rawInsert('a reversed span (startIndex 4, endIndex 2)', { range: { sheetId, dimension: 'ROWS', startIndex: 4, endIndex: 2 } });
  const r3 = await rawInsert('inheritFromBefore true at startIndex 0', { range: { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, inheritFromBefore: true });
  const r4 = await rawInsert('dimension DIMENSION_UNSPECIFIED', { range: { sheetId, dimension: 'DIMENSION_UNSPECIFIED', startIndex: 0, endIndex: 1 } });
  const r5 = await rawInsert('a negative startIndex', { range: { sheetId, dimension: 'ROWS', startIndex: -1, endIndex: 1 } });
  say(`Google's REST endpoint refused ${[r1, r2, r3, r4, r5].filter((o) => o.isError).length} of these 5 requests`);

  say('\n## G. The former insert contract: the base server\'s insert_dimension beside the head server\'s rest_insert_dimension, same arguments');
  const former = { spreadsheetId: src, range: { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, inheritFromBefore: false };
  const gb = await call('the base contract of insert_dimension', 'insert_dimension', former, before);
  now = await size();
  check('the base call inserted one row', gb.isError !== true && now.rows === rows + 1, j(now));
  rows = now.rows;
  const gh = await call('the same arguments to rest_insert_dimension at the head', 'rest_insert_dimension', former);
  now = await size();
  check('the head call inserted one row', gh.isError !== true && now.rows === rows + 1, j(now));
  rows = now.rows;
  check('the two results are equal', gb.isError !== true && canon(gb.structuredContent) === canon(gh.structuredContent));
  const gx = await call('the same arguments to insert_dimension at the head', 'insert_dimension', former);
  now = await size();
  check('refused, naming range; nothing was inserted', refused(gx, 'range') && now.rows === rows, j(now));
  colA = await values(src, 'Sheet1!B1:B20');
  say(`Sheet1!B1:B20 at the end of the inserts: ${j(colA)}`);
  check('the five seeded values are all present, in order, with every inserted row empty', j(colA.flat()) === j(['r1', 'r2', 'r3', 'r4', 'r5']));

  say('\n## H. copy_sheet_to_another_spreadsheet copies the source sheet into the destination');
  const sourceTabs = await tabs(src);
  const h1 = await call('copy the source sheet to the destination spreadsheet', 'copy_sheet_to_another_spreadsheet', { spreadsheetId: src, sheetId, destinationSpreadsheetId: dst });
  const copied = h1.structuredContent?.content ?? {};
  say(`content keys: ${j(Object.keys(copied))}`);
  check('content has no status key (REST sends none)', !('status' in copied));
  let destinationTabs = await tabs(dst);
  say(`destination sheets afterwards: ${j(destinationTabs)}`);
  const arrived = destinationTabs.find((t) => t.sheetId === copied.sheetId);
  check('the destination has one more sheet, and content.sheetId is that sheet', destinationTabs.length === 2 && arrived !== undefined);
  check('content.title, content.index, and the grid size are that sheet\'s', arrived && copied.title === arrived.title && copied.index === arrived.index && copied.gridProperties?.rowCount === arrived.rowCount && copied.gridProperties?.columnCount === arrived.columnCount);
  check('the copy has the source sheet\'s size', arrived && arrived.rowCount === rows && arrived.columnCount === columns, j({ rows, columns }));
  check('content.sheetId is not the ID of the sheet that was copied, nor of the sheet the destination already had', copied.sheetId !== sheetId && copied.sheetId !== 0);
  check('the source spreadsheet is unchanged', j(await tabs(src)) === j(sourceTabs));
  const want = await values(src, 'Sheet1!A1:C20');
  const got = await values(dst, `'${copied.title}'!A1:C20`);
  say(`source Sheet1!A1:C20: ${j(want)}`);
  say(`destination '${copied.title}'!A1:C20: ${j(got)}`);
  check('the copy holds the source cells', j(want) === j(got) && Array.isArray(got) && got.length > 0);

  say('\n## I. copy_sheet beside it: the same copy through the REST method, at the head and at the base');
  const args = { spreadsheetId: src, sheetId, destinationSpreadsheetId: dst };
  const ih = await call('copy_sheet at the head', 'copy_sheet', args);
  const ib = await call('copy_sheet at the base', 'copy_sheet', args, before);
  destinationTabs = await tabs(dst);
  say(`destination sheets afterwards: ${j(destinationTabs)}`);
  check('each call added one sheet to the destination, and each top-level sheetId is one of them', destinationTabs.length === 4 && [ih, ib].every((o) => o.isError !== true && destinationTabs.some((t) => t.sheetId === o.structuredContent.sheetId)));
  check('copy_sheet answers at the top level, with no content member', ih.structuredContent && !('content' in ih.structuredContent) && typeof ih.structuredContent.sheetId === 'number');
  check('the head and base results have the same members', j(Object.keys(ih.structuredContent ?? {}).sort()) === j(Object.keys(ib.structuredContent ?? {}).sort()), j(Object.keys(ih.structuredContent ?? {})));
  say(`members of the tool's content that the method's projection does not carry: ${j(Object.keys(copied).filter((k) => !(k in (ih.structuredContent ?? {}))))}`);
  check('every member the method returns is also in the tool\'s content', Object.keys(ih.structuredContent ?? {}).every((k) => k in copied));

  say('\n## J. Equal source and destination IDs (an observation of REST through the tool; the tool forwards the call)');
  const j1 = await call('destinationSpreadsheetId equal to spreadsheetId', 'copy_sheet_to_another_spreadsheet', { spreadsheetId: src, sheetId, destinationSpreadsheetId: src });
  const sourceAfter = await tabs(src);
  say(`source sheets afterwards: ${j(sourceAfter.map(({ sheetId: id, title, index }) => ({ sheetId: id, title, index })))}`);
  check(j1.isError ? 'Google refused it as a tool error and the source has the sheets it had' : 'Google accepted it: the source has one more sheet, and content.sheetId is that sheet', j1.isError ? sourceAfter.length === sourceTabs.length : sourceAfter.length === sourceTabs.length + 1 && sourceAfter.some((t) => t.sheetId === j1.structuredContent.content.sheetId && t.sheetId !== sheetId));

  say('\n## K. copy_sheet_to_another_spreadsheet: refusals before a request, and errors from Google');
  const k1 = await call('no destinationSpreadsheetId', 'copy_sheet_to_another_spreadsheet', { spreadsheetId: src, sheetId });
  check('refused, naming destinationSpreadsheetId', refused(k1, 'destinationSpreadsheetId'));
  const k2 = await call('an argument the page does not list', 'copy_sheet_to_another_spreadsheet', { ...args, title: 'must-not-be-used' });
  check('refused, naming title', refused(k2, 'title'));
  const k3 = await call('sheetId as a string', 'copy_sheet_to_another_spreadsheet', { ...args, sheetId: String(sheetId) });
  check('refused, naming sheetId', refused(k3, 'sheetId'));
  const k4 = await call('a sheetId the source does not have', 'copy_sheet_to_another_spreadsheet', { ...args, sheetId: 999999 });
  check('isError true', k4.isError === true);
  const k5 = await call('a destination that does not exist', 'copy_sheet_to_another_spreadsheet', { ...args, destinationSpreadsheetId: 'proof-241-no-such-destination' });
  check('isError true', k5.isError === true);
  check('the destination still has the four sheets it had', (await tabs(dst)).length === 4);
} finally {
  say('\n## Cleanup');
  const drive = await connect(head, 'drive');
  for (const id of made) {
    const del = await drive.callTool({ name: 'delete_file', arguments: { fileId: id } });
    say(`drive delete_file ${id}: ${del.isError ? `isError ${j(del.content)}` : j(del.structuredContent)}`);
    const gone = await drive.callTool({ name: 'get_file_metadata', arguments: { fileId: id } });
    say(`drive get_file_metadata afterwards: ${gone.isError ? `isError ${j(gone.content)}` : `STILL PRESENT ${j(gone.structuredContent)}`}`);
    check('Drive no longer has the file', gone.isError === true);
    // The Sheets API can keep answering for a few seconds after Drive has deleted the file. Only
    // "Requested entity was not found." counts as gone; any other error is read again.
    const started = Date.now();
    let unreadable = false;
    for (let attempt = 1; attempt <= 20 && !unreadable; attempt++) {
      const again = await sheets.callTool({ name: 'get_values', arguments: { spreadsheetId: id, range: 'Sheet1!A1' } });
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      if (again.isError && j(again.content).includes('Requested entity was not found.')) {
        say(`sheets get_values afterwards (read ${attempt}, ${seconds} s after Drive confirmed the delete): isError ${j(again.content)}`);
        unreadable = true;
      } else {
        say(`sheets get_values afterwards (read ${attempt}, ${seconds} s): ${again.isError ? `isError ${j(again.content)}` : 'still readable'}`);
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
    check('Sheets no longer reads the spreadsheet', unreadable);
  }
  say(`spreadsheets created by the pass: ${made.length}; deleted and confirmed gone above`);
  await drive.close();
  await before.close();
  await sheets.close();
}
say(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
