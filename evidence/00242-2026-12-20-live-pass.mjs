// Live pass through the built stdio servers on a disposable spreadsheet (a dedicated test
// account only). An MCP client speaks to `node <checkout>/dist/sheets/index.js` at the head and
// at the base; everything is a tools/call on the served surface. The spreadsheet is created by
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
say('# Live pass: append_values, batch_clear_values, rest_append_values, and rest_batch_clear_values through the built Sheets stdio server');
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
const values = (out) => out.structuredContent?.values;
const content = (out) => out.structuredContent?.content;
const refused = (out, word) => out.isError === true && j(out.content).includes(word);

const created = await sheets.callTool({ name: 'create_spreadsheet', arguments: { title: 'proof-242 disposable' } });
const id = created.structuredContent?.spreadsheetId;
if (!id) throw new Error(`create_spreadsheet failed: ${j(created.content)}`);
say(`created disposable spreadsheet ${id} (create_spreadsheet)`);
// What a cell holds as entered: a string, a number, a boolean, or a formula.
async function entered(range) {
  const out = await sheets.callTool({ name: 'get_spreadsheet', arguments: { spreadsheetId: id, includeGridData: true, ranges: [range] } });
  if (out.isError) return `isError ${j(out.content)}`;
  const rows = out.structuredContent?.sheets?.[0]?.data?.[0]?.rowData ?? [];
  return rows.map((row) => (row.values ?? []).map((cell) => cell.userEnteredValue ?? null));
}
// Stored values of a range, types kept (the REST read, unformatted). A helper read, printed in one line.
async function stored(range) {
  const out = await sheets.callTool({ name: 'rest_get_values', arguments: { spreadsheetId: id, range, valueRenderOption: 'UNFORMATTED_VALUE' } });
  if (out.isError) return `isError ${j(out.content)}`;
  return out.structuredContent?.values ?? [];
}
let drive;
try {
  say('\n## A. append_values: the rows land after the table the range finds, and content names the table and the appended range');
  const seed = [['Name', 'Score', 'Active'], ['Ada', 100, true]];
  await call('seed a 2 by 3 table at A1 (update_values)', 'update_values', { spreadsheetId: id, range: 'Sheet1!A1:C2', values: seed });
  const rows = [['Bob', 7, false], ['Cy', 8.5, true]];
  const a1 = await call('append two rows, a string, a number, and a boolean in each', 'append_values', { spreadsheetId: id, range: 'Sheet1!A1', values: rows });
  say(`content keys: ${j(Object.keys(content(a1) ?? {}))}; updates keys: ${j(Object.keys(content(a1)?.updates ?? {}))}`);
  check('the result has content and nothing else at the top level', j(Object.keys(a1.structuredContent ?? {})) === j(['content']));
  check('content.tableRange is the table the search found, before the append', content(a1)?.tableRange === 'Sheet1!A1:C2', j(content(a1)?.tableRange));
  check('content.updates names the appended range and its counts', content(a1)?.updates?.updatedRange === 'Sheet1!A3:C4' && content(a1)?.updates?.updatedRows === 2 && content(a1)?.updates?.updatedColumns === 3 && content(a1)?.updates?.updatedCells === 6, j(content(a1)?.updates));
  check('content.spreadsheetId and content.updates.spreadsheetId are the spreadsheet', content(a1)?.spreadsheetId === id && content(a1)?.updates?.spreadsheetId === id);
  check('content has no status key (REST sends none)', !('status' in (content(a1) ?? {})));
  const a2 = await call('read the table back as the sheet displays it', 'get_values', { spreadsheetId: id, range: 'Sheet1!A1:C10' });
  check('four rows: the seed, then the two appended rows in order', j(values(a2)) === j([['Name', 'Score', 'Active'], ['Ada', '100', 'TRUE'], ['Bob', '7', 'FALSE'], ['Cy', '8.5', 'TRUE']]));
  const a3 = await stored('Sheet1!A3:C4');
  say(`\nstored values of A3:C4, unformatted (rest_get_values): ${j(a3)}`);
  check('the appended cells hold the values that were sent, types kept', j(a3) === j(rows));
  const a4 = await call('a range given in R1C1 notation, and a range inside the table rather than at its corner', 'append_values', { spreadsheetId: id, range: 'Sheet1!R2C2', values: [['Di', 9, true]] });
  check('the same table is found and the row lands after its last row', content(a4)?.tableRange === 'Sheet1!A1:C4' && content(a4)?.updates?.updatedRange === 'Sheet1!A5:C5', j(content(a4)));

  say('\n## B. Typed text: append_values stores it as given; rest_append_values with USER_ENTERED parses it');
  const typed = [['=1+1', '2026-01-02', '007']];
  const b1 = await call('typed text through append_values', 'append_values', { spreadsheetId: id, range: 'Sheet1!A1', values: typed });
  const b2 = await call('the same row through rest_append_values with USER_ENTERED', 'rest_append_values', { spreadsheetId: id, range: 'Sheet1!A1', values: typed, valueInputOption: 'USER_ENTERED' });
  check('the two rows landed at A6:C6 and A7:C7', content(b1)?.updates?.updatedRange === 'Sheet1!A6:C6' && b2.structuredContent?.updates?.updatedRange === 'Sheet1!A7:C7');
  check('rest_append_values returns the append response at the top level, not under content', b2.isError !== true && !('content' in b2.structuredContent) && b2.structuredContent.tableRange === 'Sheet1!A1:C6');
  const b3 = await stored('Sheet1!A6:C7');
  say(`\nstored values of A6:C7, unformatted: ${j(b3)}`);
  check('row 6 (append_values) is the three strings as sent', j(b3?.[0]) === j(typed[0]));
  check('row 7 (USER_ENTERED) is a formula result and two numbers', Array.isArray(b3?.[1]) && b3[1].every((v) => typeof v === 'number') && b3[1][0] === 2, j(b3?.[1]));
  const b4 = await entered('Sheet1!A6:A7');
  say(`as entered (get_spreadsheet with includeGridData, userEnteredValue of A6 and A7): ${j(b4)}`);
  check('A6 holds a string value and A7 holds a formula value', j(b4) === j([[{ stringValue: '=1+1' }], [{ formulaValue: '=1+1' }]]));

  say('\n## C. Where the rows land when no insertion option is sent: append_values beside rest_append_values with each option');
  say('Markers S8, S9, and S10 sit in G8:G10, beside the three rows after the table (A1:C7). An append that inserts a row pushes the markers below it down; an append that overwrites leaves them.');
  await call('markers (update_values)', 'update_values', { spreadsheetId: id, range: 'Sheet1!G8:G10', values: [['S8'], ['S9'], ['S10']] });
  const markers = async () => (await stored('Sheet1!G8:G13')).map((row) => row[0] ?? '');
  const m0 = await markers();
  say(`markers G8:G13 before: ${j(m0)}`);
  const c1 = await call('append_values, one row', 'append_values', { spreadsheetId: id, range: 'Sheet1!A1', values: [['tool', 1, true]] });
  const m1 = await markers();
  say(`\nappended at ${j(content(c1)?.updates?.updatedRange)}; markers G8:G13 after: ${j(m1)}`);
  const c2 = await call('rest_append_values with insertDataOption OVERWRITE, one row', 'rest_append_values', { spreadsheetId: id, range: 'Sheet1!A1', values: [['overwrite', 2, true]], valueInputOption: 'RAW', insertDataOption: 'OVERWRITE' });
  const m2 = await markers();
  say(`\nappended at ${j(c2.structuredContent?.updates?.updatedRange)}; markers G8:G13 after: ${j(m2)}`);
  const c3 = await call('rest_append_values with insertDataOption INSERT_ROWS, one row', 'rest_append_values', { spreadsheetId: id, range: 'Sheet1!A1', values: [['insert', 3, true]], valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' });
  const m3 = await markers();
  say(`\nappended at ${j(c3.structuredContent?.updates?.updatedRange)}; markers G8:G13 after: ${j(m3)}`);
  check('the three appends landed on rows 8, 9, and 10', content(c1)?.updates?.updatedRange === 'Sheet1!A8:C8' && c2.structuredContent?.updates?.updatedRange === 'Sheet1!A9:C9' && c3.structuredContent?.updates?.updatedRange === 'Sheet1!A10:C10');
  check('append_values moved no marker, as explicit OVERWRITE moved none', j(m1) === j(m0) && j(m2) === j(m0));
  check('INSERT_ROWS inserted a row: the marker beside the appended row moved down one', j(m3) !== j(m0) && m3[2] === '' && m3[3] === 'S10', j(m3));

  say('\n## D. batch_clear_values: several ranges in one call, and the cleared ranges under content');
  const block = [['a', 'b', 'keep', 'd', 'e'], ['a2', 'b2', 'keep2', 'd2', 'e2']];
  await call('seed A15:E16 (update_values)', 'update_values', { spreadsheetId: id, range: 'Sheet1!A15:E16', values: block });
  const d1 = await call('clear two ranges, leaving the column between them', 'batch_clear_values', { spreadsheetId: id, ranges: ['Sheet1!A15:B16', 'Sheet1!D15:E16'] });
  check('the result has content and nothing else at the top level (no top-level clearedRanges)', j(Object.keys(d1.structuredContent ?? {})) === j(['content']));
  say(`content keys: ${j(Object.keys(content(d1) ?? {}))}`);
  check('content.clearedRanges lists both ranges, in request order', j(content(d1)?.clearedRanges) === j(['Sheet1!A15:B16', 'Sheet1!D15:E16']));
  check('content.spreadsheetId is the spreadsheet; content has no status key', content(d1)?.spreadsheetId === id && !('status' in (content(d1) ?? {})));
  const d2 = await stored('Sheet1!A15:E16');
  say(`\nstored values of A15:E16 afterwards: ${j(d2)}`);
  check('only the column between the two ranges still holds values', j(d2) === j([['', '', 'keep'], ['', '', 'keep2']]));
  const d3 = await call('the same call again', 'batch_clear_values', { spreadsheetId: id, ranges: ['Sheet1!A15:B16', 'Sheet1!D15:E16'] });
  check('the repeat answers with the same content', canon(content(d3)) === canon(content(d1)));
  await call('seed I1:I3 (update_values)', 'update_values', { spreadsheetId: id, range: 'Sheet1!I1:I3', values: [['x'], ['y'], ['z']] });
  const d4 = await call('an unbounded range, and a range in R1C1 notation', 'batch_clear_values', { spreadsheetId: id, ranges: ['Sheet1!I:I', 'Sheet1!R15C3:R16C3'] });
  check('clearedRanges reports the actual extents, in A1 notation', Array.isArray(content(d4)?.clearedRanges) && content(d4).clearedRanges.length === 2 && /^Sheet1!I1:I\d+$/.test(content(d4).clearedRanges[0]) && content(d4).clearedRanges[1] === 'Sheet1!C15:C16', j(content(d4)?.clearedRanges));
  const d5 = await stored('Sheet1!A15:I16');
  const d6 = await stored('Sheet1!I1:I3');
  say(`\nstored values of A15:I16 afterwards: ${j(d5)}; of I1:I3: ${j(d6)}`);
  check('both ranges are empty', j(d5) === j([]) && j(d6) === j([]));
  const tableBefore = await stored('Sheet1!A1:C10');
  const d7 = await call('an empty ranges list: this server forwards it, so the answer is Google\'s', 'batch_clear_values', { spreadsheetId: id, ranges: [] });
  say(`observed: an empty list ${d7.isError ? 'comes back from Google as a tool error' : 'is accepted by Google'}`);
  check('the empty list was not refused by this server\'s input schema', !(d7.isError === true && /Invalid arguments|Too small|expected array to have/i.test(j(d7.content))));
  check('the table is unchanged after the empty-list call', j(await stored('Sheet1!A1:C10')) === j(tableBefore));

  say('\n## E. Calls refused by this server before a request is sent; the table (A1:C10) must stay as it is');
  const e1 = await call('append_values with the argument the former contract required', 'append_values', { spreadsheetId: id, range: 'Sheet1!A1', values: [['must-not-be-appended']], valueInputOption: 'USER_ENTERED' });
  check('refused, naming valueInputOption', refused(e1, 'valueInputOption'));
  const e2 = await call('append_values with an insertion option', 'append_values', { spreadsheetId: id, range: 'Sheet1!A1', values: [['must-not-be-appended']], insertDataOption: 'INSERT_ROWS' });
  check('refused, naming insertDataOption', refused(e2, 'insertDataOption'));
  const e3 = await call('append_values with an object in a cell (Google\'s served schema leaves a cell untyped; this one does not)', 'append_values', { spreadsheetId: id, range: 'Sheet1!A1', values: [[{ nested: true }]] });
  check('refused', e3.isError === true);
  const e4 = await call('batch_clear_values with an argument it does not take, aimed at the table', 'batch_clear_values', { spreadsheetId: id, ranges: ['Sheet1!A1:C10'], dataFilters: [] });
  check('refused, naming dataFilters', refused(e4, 'dataFilters'));
  const e5 = await call('batch_clear_values with a range that is not a string', 'batch_clear_values', { spreadsheetId: id, ranges: ['Sheet1!A1:C10', 7] });
  check('refused whole: the valid first range is not cleared either', e5.isError === true);
  const e6 = await call('rest_batch_clear_values with an empty ranges list', 'rest_batch_clear_values', { spreadsheetId: id, ranges: [] });
  check('refused by the method\'s own minimum of one range', e6.isError === true);
  const tableAfter = await stored('Sheet1!A1:C12');
  say(`\nstored values of A1:C12 afterwards: ${j(tableAfter)}`);
  check('nothing was appended or cleared by any refused call', j(tableAfter) === j(tableBefore));

  say('\n## F. Errors from Google arrive as tool errors');
  const f1 = await call('append_values to a sheet that does not exist', 'append_values', { spreadsheetId: id, range: 'NoSuchSheet!A1', values: [['x']] });
  check('isError true', f1.isError === true);
  const f2 = await call('batch_clear_values naming a sheet that does not exist beside a real range', 'batch_clear_values', { spreadsheetId: id, ranges: ['Sheet1!A1:C1', 'NoSuchSheet!A1'] });
  check('isError true', f2.isError === true);
  const f3 = await stored('Sheet1!A1:C1');
  say(`\nobserved: the real range beside it afterwards holds ${j(f3)} (${j(f3) === j([seed[0]]) ? 'not cleared: Google refused the call whole' : 'cleared: Google applied the valid range'})`);

  say('\n## G. The former contracts: the base server\'s append_values and batch_clear_values beside the head server\'s rest_append_values and rest_batch_clear_values');
  say('Two tabs, Base and Head, hold the same seed; the base server acts on Base and the head server on Head, with the same arguments but for the tab name. Results are compared with the tab name replaced by TAB.');
  for (const tab of ['Base', 'Head']) {
    const added = await sheets.callTool({ name: 'add_sheet', arguments: { spreadsheetId: id, title: tab } });
    if (added.isError) throw new Error(`add_sheet ${tab} failed: ${j(added.content)}`);
    const seeded = await sheets.callTool({ name: 'update_values', arguments: { spreadsheetId: id, range: `${tab}!A1:C2`, values: seed } });
    if (seeded.isError) throw new Error(`seed ${tab} failed: ${j(seeded.content)}`);
  }
  say('added tabs Base and Head (add_sheet) and seeded A1:C2 of each (update_values)');
  const neutral = (out, tab) => canon(out.structuredContent).replaceAll(`${tab}!`, 'TAB!');
  const appendArgs = (tab) => ({ spreadsheetId: id, range: `${tab}!A1`, values: [['=1+1', '2026-01-02', 'text'], ['second', 2, false]], valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS', includeValuesInResponse: true, responseValueRenderOption: 'UNFORMATTED_VALUE' });
  const g1 = await call('the base contract of append_values, every option set', 'append_values', appendArgs('Base'), before);
  const g2 = await call('the same arguments to rest_append_values at the head', 'rest_append_values', appendArgs('Head'));
  check('the two results are equal', g1.isError !== true && g2.isError !== true && neutral(g1, 'Base') === neutral(g2, 'Head'));
  check('the result is the former projection: top-level spreadsheetId, tableRange, and updates with the values read back', j(Object.keys(g2.structuredContent ?? {}).sort()) === j(['spreadsheetId', 'tableRange', 'updates']) && Array.isArray(g2.structuredContent.updates?.updatedData?.values));
  const columnArgs = (tab) => ({ spreadsheetId: id, range: `${tab}!A1`, values: [['c1', 'c2', 'c3']], majorDimension: 'COLUMNS', valueInputOption: 'RAW' });
  const g3 = await call('the base contract of append_values, by column, no insertion option', 'append_values', columnArgs('Base'), before);
  const g4 = await call('the same arguments to rest_append_values at the head', 'rest_append_values', columnArgs('Head'));
  check('the two results are equal', g3.isError !== true && g4.isError !== true && neutral(g3, 'Base') === neutral(g4, 'Head'));
  const tabs = async () => [await stored('Base!A1:E10'), await stored('Head!A1:E10')];
  const [gb, gh] = await tabs();
  say(`\nstored values of Base!A1:E10: ${j(gb)}`);
  say(`stored values of Head!A1:E10: ${j(gh)}`);
  check('the two tabs hold the same cells', j(gb) === j(gh));
  const g5 = await call('the base append_values arguments sent to append_values at the head', 'append_values', appendArgs('Head'));
  check('refused, naming an argument the tool does not take; none is reinterpreted', g5.isError === true && /valueInputOption|insertDataOption|includeValuesInResponse|responseValueRenderOption/.test(j(g5.content)));
  check('the Head tab is unchanged after the refused call', j((await tabs())[1]) === j(gh));
  const clearArgs = (tab) => ({ spreadsheetId: id, ranges: [`${tab}!A1:B1`, `${tab}!C2:C3`] });
  const g6 = await call('the base contract of batch_clear_values', 'batch_clear_values', clearArgs('Base'), before);
  const g7 = await call('the same arguments to rest_batch_clear_values at the head', 'rest_batch_clear_values', clearArgs('Head'));
  check('the two results are equal', g6.isError !== true && g7.isError !== true && neutral(g6, 'Base') === neutral(g7, 'Head'));
  check('the result is the former projection: top-level spreadsheetId and clearedRanges', j(Object.keys(g7.structuredContent ?? {}).sort()) === j(['clearedRanges', 'spreadsheetId']) && j(g7.structuredContent.clearedRanges) === j(['Head!A1:B1', 'Head!C2:C3']));
  const [gb2, gh2] = await tabs();
  say(`\nstored values of Base!A1:E10: ${j(gb2)}`);
  say(`stored values of Head!A1:E10: ${j(gh2)}`);
  check('the two tabs hold the same cells, and the cleared cells are empty', j(gb2) === j(gh2) && j(gb2) !== j(gb));
  const again = { spreadsheetId: id, ranges: ['Base!A4:B4', 'Head!A4:B4'] };
  const g8 = await call('a call shaped for the base batch_clear_values, sent to batch_clear_values at the head', 'batch_clear_values', again);
  check('not refused: the same two arguments are the tool\'s arguments', g8.isError !== true);
  check('the cleared ranges are under content, and the top-level clearedRanges a former caller read is absent', j(content(g8)?.clearedRanges) === j(again.ranges) && !('clearedRanges' in (g8.structuredContent ?? {})));
  const [gb3, gh3] = await tabs();
  check('the ranges were cleared on both tabs', j(gb3) === j(gh3) && j(gb3) !== j(gb2), j(gb3));
  const g9 = await call('the base batch_clear_values with an empty ranges list', 'batch_clear_values', { spreadsheetId: id, ranges: [] }, before);
  check('refused at the base by the minimum of one range', g9.isError === true);
} finally {
  say('\n## Cleanup');
  drive = await connect(head, 'drive');
  const del = await drive.callTool({ name: 'delete_file', arguments: { fileId: id } });
  say(`drive delete_file ${id}: ${del.isError ? `isError ${j(del.content)}` : j(del.structuredContent)}`);
  const gone = await drive.callTool({ name: 'get_file_metadata', arguments: { fileId: id } });
  say(`drive get_file_metadata afterwards: ${gone.isError ? `isError ${j(gone.content)}` : `STILL PRESENT ${j(gone.structuredContent)}`}`);
  check('Drive no longer has the file', gone.isError === true);
  // The Sheets API can keep answering for a few seconds after Drive has deleted the file. Only
  // "Requested entity was not found." counts as gone; any other error is read again.
  const started = Date.now();
  let unreadable = false;
  for (let attempt = 1; attempt <= 20; attempt++) {
    const again = await sheets.callTool({ name: 'get_values', arguments: { spreadsheetId: id, range: 'Sheet1!A1' } });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (again.isError && j(again.content).includes('Requested entity was not found')) {
      say(`sheets get_values afterwards (read ${attempt}, ${seconds} s after the delete was confirmed by Drive): isError ${j(again.content)}`);
      unreadable = true;
      break;
    }
    say(`sheets get_values afterwards (read ${attempt}, ${seconds} s): ${again.isError ? `isError ${j(again.content)}` : 'still readable'}`);
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  check('Sheets no longer reads the spreadsheet', unreadable);
  await drive.close();
  await before.close();
  await sheets.close();
}
say(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
