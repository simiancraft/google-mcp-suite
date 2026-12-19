// Live pairwise pass for #413: set_data_validation carrying the three dropdown chip fields, read
// back through get_spreadsheet grid data, and cleared with clear_data_validation on the same range.
// Runs against the dedicated test account, over stdio, at one built checkout. The only file it
// touches is a spreadsheet it creates, and it deletes that spreadsheet before it ends.
// usage: node live-driver.mjs <checkout> <transcript-out>
import { appendFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const [, , checkout, outFile] = process.argv;
const sdk = (p) =>
  import(pathToFileURL(`${checkout}/node_modules/@modelcontextprotocol/sdk/dist/esm/${p}`).href);
const { Client } = await sdk('client/index.js');
const { StdioClientTransport } = await sdk('client/stdio.js');

writeFileSync(outFile, '');
// Any address is redacted as the transcript is written; nothing else is edited.
const red = (s) => s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[address]');
const log = (kind, payload) => {
  const line = red(JSON.stringify([new Date().toISOString(), kind, payload]));
  console.log(line);
  appendFileSync(outFile, `${line}\n`);
};
// Groups: "accept" is a rule that names a chip field, set and read back; "existing" is a rule that
// names none; "refuse" is an input the server must turn away before any request to Google;
// "clear" is the issue's clear of the same range; "cleanup" is the pairwise teardown.
const tally = {};
const check = (group, name, cond, detail) => {
  tally[group] ??= { ok: 0, fail: 0 };
  tally[group][cond ? 'ok' : 'fail']++;
  log(cond ? 'check ok' : 'check FAIL', detail === undefined ? { group, name } : { group, name, detail });
  return cond;
};

async function connect(service) {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [`${checkout}/dist/${service}/index.js`],
    env: { ...process.env, GOOGLE_MCP_ACCOUNT: 'agents' },
    stderr: 'pipe',
  });
  transport.stderr?.on('data', (d) => log(`${service} stderr`, String(d)));
  const client = new Client({ name: 'proof-413', version: '1.0.0' });
  await client.connect(transport);
  return { client, transport };
}

// Returns { ok, result } or { ok: false, error }; never throws for a tool error.
async function attempt(c, name, input, { quiet = false } = {}) {
  try {
    const r = await c.client.callTool({ name, arguments: input });
    if (r.isError) {
      const error = (r.content ?? []).map((x) => x.text).join('\n');
      log(`call ${name} (isError)`, { input, error });
      return { ok: false, error };
    }
    if (!quiet) log(`call ${name}`, { input, result: r.structuredContent });
    return { ok: true, result: r.structuredContent };
  } catch (e) {
    const error = String(e?.message ?? e);
    log(`call ${name} (threw)`, { input, error });
    return { ok: false, error };
  }
}
async function call(c, name, input, opts) {
  const r = await attempt(c, name, input, opts);
  if (!r.ok) throw new Error(`${name} failed: ${r.error}`);
  return r.result;
}

const stamp = new Date().toISOString();
const title = `proof-413 ${stamp}`;
const SEARCH = "title contains 'proof-413'";
const COLS = 'ABCDEFGHIJKLMNO';
const near = (a, b) => typeof a === 'number' && Math.abs(a - b) < 0.003;
const rgbNear = (c, want) => !!c && near(c.red ?? 0, want.red ?? 0) && near(c.green ?? 0, want.green ?? 0) && near(c.blue ?? 0, want.blue ?? 0);

let sheets;
let drive;
let spreadsheetId;
let deleted = false;

try {
  sheets = await connect('sheets');
  drive = await connect('drive');
  const commit = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim();
  log('build', { commit, note: 'servers dist/sheets/index.js and dist/drive/index.js over stdio, GOOGLE_MCP_ACCOUNT bound to the test account' });
  const { tools } = await sheets.client.listTools();
  const served = tools.find((t) => t.name === 'set_data_validation');
  log('tools/list set_data_validation', {
    description: served.description,
    ruleProperties: Object.keys(served.inputSchema.properties.rule.properties),
    conditionProperties: Object.keys(served.inputSchema.properties.rule.properties.condition.properties),
    valueProperties: Object.keys(served.inputSchema.properties.rule.properties.condition.properties.values.items.properties),
  });

  const before = await call(drive, 'search_files', { query: SEARCH }, { quiet: true });
  log('baseline', { query: SEARCH, files: before.files.length });

  const made = await call(sheets, 'create_spreadsheet', { title, sheets: [{ title: 'Chips' }, { title: 'Lists' }] }, { quiet: true });
  spreadsheetId = made.spreadsheetId;
  const sheetId = made.sheets.find((s) => s.title === 'Chips').sheetId;
  log('created', { spreadsheetId, title, chipsSheetId: sheetId });
  await call(sheets, 'update_values', { spreadsheetId, range: 'Lists!A1:A3', values: [['red'], ['green'], ['blue']], valueInputOption: 'RAW' }, { quiet: true });

  // Each case owns rows 2 to 4 of one column of Chips; rows 1 and 5 stay outside every range.
  const rangeOf = (col) => ({ sheetId, startRowIndex: 1, endRowIndex: 4, startColumnIndex: col, endColumnIndex: col + 1 });
  // Reads rows 1 to 5 of a column and returns, per cell, only the dataValidation member (the
  // cells' default formats are left out of the transcript; nothing else is on these cells).
  const readColumn = async (col, label) => {
    const a1 = `Chips!${COLS[col]}1:${COLS[col]}5`;
    const got = await call(sheets, 'get_spreadsheet', { spreadsheetId, ranges: [a1], includeGridData: true }, { quiet: true });
    const block = got.sheets.find((s) => s.title === 'Chips').data[0];
    const cells = [0, 1, 2, 3, 4].map((row) => {
      const cell = block.rowData?.[row - block.startRow]?.values?.[col - block.startColumn] ?? {};
      return { cell: `${COLS[col]}${row + 1}`, dataValidation: cell.dataValidation ?? null };
    });
    log(`read ${label}`, { get_spreadsheet: { ranges: [a1], includeGridData: true }, startRow: block.startRow, startColumn: block.startColumn, cells });
    return cells;
  };
  const inRange = (cells) => cells.slice(1, 4).map((c) => c.dataValidation);
  const outside = (cells) => [cells[0], cells[4]].every((c) => c.dataValidation === null);
  const setRule = (col, rule) => attempt(sheets, 'set_data_validation', { spreadsheetId, range: rangeOf(col), rule });

  const blank = await readColumn(0, 'column A before any rule');
  check('accept', 'the test range starts with no data validation', blank.every((c) => c.dataValidation === null));

  // ---- A: the issue's case. A multi-select chip dropdown with a styled option.
  const BG = { red: 0.8, green: 0.9, blue: 1 };
  const FG = { red: 0.1, green: 0.2, blue: 0.4 };
  const chipRule = {
    condition: {
      type: 'ONE_OF_LIST',
      values: [
        { userEnteredValue: 'open', dropdownStyle: { backgroundColorStyle: { rgbColor: BG }, foregroundColorStyle: { rgbColor: FG } } },
        { userEnteredValue: 'closed' },
      ],
      allowMultipleSelections: true,
    },
    strict: true,
    showCustomUi: true,
    customUiMode: 'CHIP',
  };
  {
    const set = await setRule(0, chipRule);
    check('accept', 'A: the multi-select chip rule is accepted', set.ok, set.error);
    const cells = await readColumn(0, 'A after set (CHIP, allowMultipleSelections true, styled option)');
    const rules = inRange(cells);
    check('accept', 'A: customUiMode reads back CHIP on all three cells', rules.every((r) => r?.customUiMode === 'CHIP'));
    check('accept', 'A: condition.allowMultipleSelections reads back true on all three cells', rules.every((r) => r?.condition?.allowMultipleSelections === true));
    check('accept', 'A: the list reads back as ONE_OF_LIST open, closed, strict, with the custom UI', rules.every((r) => r?.condition?.type === 'ONE_OF_LIST' && r.condition.values?.map((v) => v.userEnteredValue).join() === 'open,closed' && r.strict === true && r.showCustomUi === true));
    check('accept', 'A: values[0].dropdownStyle reads back the background and text color sent', rules.every((r) => rgbNear(r?.condition?.values?.[0]?.dropdownStyle?.backgroundColorStyle?.rgbColor, BG) && rgbNear(r?.condition?.values?.[0]?.dropdownStyle?.foregroundColorStyle?.rgbColor, FG)));
    check('accept', 'A: the rule stops at the range; A1 and A5 have none', outside(cells));
    log('observation', { what: 'A: dropdownStyle Google returns for the option sent without one', value: rules[0]?.condition?.values?.[1]?.dropdownStyle ?? null });
  }

  // ---- B: the other mode and the explicit false.
  {
    const set = await setRule(1, {
      condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'yes' }, { userEnteredValue: 'no' }], allowMultipleSelections: false },
      showCustomUi: true,
      customUiMode: 'ARROW',
    });
    check('accept', 'B: an ARROW rule with allowMultipleSelections false is accepted', set.ok, set.error);
    const cells = await readColumn(1, 'B after set (ARROW, allowMultipleSelections false)');
    const rules = inRange(cells);
    check('accept', 'B: reads back as a yes, no dropdown that is not a chip and not multi-select', rules.every((r) => r?.condition?.type === 'ONE_OF_LIST' && r.condition.values?.map((v) => v.userEnteredValue).join() === 'yes,no' && r.showCustomUi === true && r.customUiMode !== 'CHIP' && r.condition.allowMultipleSelections !== true) && outside(cells));
    log('observation', { what: 'B: how ARROW and an explicit false read back', customUiMode: rules[0]?.customUiMode ?? null, allowMultipleSelections: rules[0]?.condition?.allowMultipleSelections ?? null });
  }

  // ---- C, E, F: rules that name none of the three fields.
  {
    const set = await setRule(2, { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'yes' }, { userEnteredValue: 'no' }] }, strict: true, showCustomUi: true });
    check('existing', 'C: a dropdown rule with none of the three fields is accepted', set.ok, set.error);
    const cells = await readColumn(2, 'C after set (ONE_OF_LIST, no chip field)');
    const rules = inRange(cells);
    check('existing', 'C: reads back as a strict yes, no dropdown, not a chip, not multi-select', rules.every((r) => r?.condition?.type === 'ONE_OF_LIST' && r.condition.values?.map((v) => v.userEnteredValue).join() === 'yes,no' && r.strict === true && r.showCustomUi === true && r.customUiMode !== 'CHIP' && r.condition.allowMultipleSelections !== true) && outside(cells));
    log('observation', { what: 'C: chip fields Google reports on a rule set without them', customUiMode: rules[0]?.customUiMode ?? null, allowMultipleSelections: rules[0]?.condition?.allowMultipleSelections ?? null, firstValueStyle: rules[0]?.condition?.values?.[0]?.dropdownStyle ?? null });
  }
  {
    const set = await setRule(4, { condition: { type: 'BOOLEAN' } });
    check('existing', 'E: a checkbox rule (BOOLEAN, no values) is accepted', set.ok, set.error);
    const rules = inRange(await readColumn(4, 'E after set (BOOLEAN)'));
    check('existing', 'E: reads back as BOOLEAN', rules.every((r) => r?.condition?.type === 'BOOLEAN'));
  }
  {
    const set = await setRule(5, { condition: { type: 'NUMBER_BETWEEN', values: [{ userEnteredValue: '1' }, { userEnteredValue: '10' }] }, inputMessage: 'One to ten', strict: true });
    check('existing', 'F: a number constraint with an input message is accepted', set.ok, set.error);
    const rules = inRange(await readColumn(5, 'F after set (NUMBER_BETWEEN)'));
    check('existing', 'F: reads back as NUMBER_BETWEEN 1, 10, strict, with its message', rules.every((r) => r?.condition?.type === 'NUMBER_BETWEEN' && r.condition.values?.map((v) => v.userEnteredValue).join() === '1,10' && r.strict === true && r.inputMessage === 'One to ten'));
  }

  // ---- D: the multi-select flag on the other condition type Google documents it for.
  {
    const set = await setRule(3, { condition: { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: '=Lists!A1:A3' }], allowMultipleSelections: true }, showCustomUi: true, customUiMode: 'CHIP' });
    check('accept', 'D: a ONE_OF_RANGE chip rule with allowMultipleSelections true is accepted', set.ok, set.error);
    const rules = inRange(await readColumn(3, 'D after set (ONE_OF_RANGE, CHIP, allowMultipleSelections true)'));
    check('accept', 'D: reads back ONE_OF_RANGE, CHIP, and allowMultipleSelections true', rules.every((r) => r?.condition?.type === 'ONE_OF_RANGE' && r.customUiMode === 'CHIP' && r.condition.allowMultipleSelections === true));
  }

  // ---- G to M: combinations the server does not judge. Recorded, not checked.
  const observe = async (col, what, rule) => {
    const set = await setRule(col, rule);
    const cells = await readColumn(col, `${COLS[col]} after set (${what})`);
    log('observation', { what: `${COLS[col]}: ${what}`, accepted: set.ok, error: set.error ?? null, readBack: cells[1].dataValidation });
  };
  await observe(6, 'theme colors in a dropdownStyle', { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'themed', dropdownStyle: { backgroundColorStyle: { themeColor: 'ACCENT1' }, foregroundColorStyle: { themeColor: 'BACKGROUND' } } }] }, showCustomUi: true, customUiMode: 'CHIP' });
  await observe(7, 'allowMultipleSelections true with customUiMode ARROW', { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'x' }, { userEnteredValue: 'y' }], allowMultipleSelections: true }, showCustomUi: true, customUiMode: 'ARROW' });
  await observe(8, 'customUiMode CHIP and allowMultipleSelections true without showCustomUi', { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'x' }, { userEnteredValue: 'y' }], allowMultipleSelections: true }, customUiMode: 'CHIP' });
  await observe(9, 'a dropdownStyle on a ONE_OF_RANGE value', { condition: { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: '=Lists!A1:A3', dropdownStyle: { backgroundColorStyle: { rgbColor: BG } } }] }, showCustomUi: true, customUiMode: 'CHIP' });
  await observe(11, 'a dropdownStyle with customUiMode ARROW', { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'x', dropdownStyle: { backgroundColorStyle: { rgbColor: BG } } }] }, showCustomUi: true, customUiMode: 'ARROW' });
  await observe(12, 'a dropdownStyle with showCustomUi and no customUiMode', { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'x', dropdownStyle: { backgroundColorStyle: { rgbColor: BG } } }] }, showCustomUi: true });
  await observe(10, 'an empty dropdownStyle', { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'x', dropdownStyle: {} }] }, showCustomUi: true, customUiMode: 'CHIP' });

  // ---- Refusals: turned away by input validation, so column N and the rule list stay empty.
  {
    const refused = async (name, tool, input) => {
      const r = await attempt(sheets, tool, input);
      check('refuse', name, !r.ok && /validation|unrecognized|invalid/i.test(r.error ?? ''), r.ok ? 'accepted' : undefined);
    };
    const list = { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'x' }] };
    await refused('set_data_validation refuses customUiMode CUSTOM_UI_MODE_UNSPECIFIED', 'set_data_validation', { spreadsheetId, range: rangeOf(13), rule: { condition: list, customUiMode: 'CUSTOM_UI_MODE_UNSPECIFIED' } });
    await refused('set_data_validation refuses an unknown key inside dropdownStyle', 'set_data_validation', { spreadsheetId, range: rangeOf(13), rule: { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'x', dropdownStyle: { backgroundColor: { red: 1 } } }] } } });
    await refused('set_data_validation refuses a misspelled allowMultipleSelection', 'set_data_validation', { spreadsheetId, range: rangeOf(13), rule: { condition: { ...list, allowMultipleSelection: true } } });
    const cfRange = { sheetId, startRowIndex: 1, endRowIndex: 4, startColumnIndex: 13, endColumnIndex: 14 };
    const format = { backgroundColorStyle: { rgbColor: { red: 1 } } };
    await refused('add_conditional_format_rule still refuses allowMultipleSelections on its condition', 'add_conditional_format_rule', { spreadsheetId, rule: { ranges: [cfRange], booleanRule: { condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: 'x' }], allowMultipleSelections: true }, format } } });
    await refused('add_conditional_format_rule still refuses dropdownStyle on a condition value', 'add_conditional_format_rule', { spreadsheetId, rule: { ranges: [cfRange], booleanRule: { condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: 'x', dropdownStyle: { backgroundColorStyle: { rgbColor: { red: 1 } } } }] }, format } } });
    const cells = await readColumn(13, 'N after the refused calls');
    const whole = await call(sheets, 'get_spreadsheet', { spreadsheetId }, { quiet: true });
    const rulesOnSheet = whole.sheets.find((s) => s.title === 'Chips').conditionalFormats ?? [];
    check('refuse', 'nothing reached the sheet: column N has no validation and Chips has no conditional format rule', cells.every((c) => c.dataValidation === null) && rulesOnSheet.length === 0, { conditionalFormats: rulesOnSheet.length });
  }

  // ---- Clear the same range as case A, then everything else.
  {
    const cleared = await attempt(sheets, 'clear_data_validation', { spreadsheetId, range: rangeOf(0) });
    check('clear', 'clear_data_validation on the range of case A is accepted', cleared.ok, cleared.error);
    const a = await readColumn(0, 'A after clear_data_validation on the same range');
    check('clear', 'A2 to A4 read back with no data validation', a.every((c) => c.dataValidation === null));
    const c = await readColumn(2, 'C after the clear of A (a neighbor)');
    check('clear', 'the neighbor range C2 to C4 still carries its rule', inRange(c).every((r) => r?.condition?.type === 'ONE_OF_LIST'));
    const rest = await attempt(sheets, 'clear_data_validation', { spreadsheetId, range: { sheetId, startRowIndex: 0, endRowIndex: 6, startColumnIndex: 0, endColumnIndex: 15 } });
    check('clear', 'clear_data_validation over A1:O6 is accepted', rest.ok, rest.error);
    const got = await call(sheets, 'get_spreadsheet', { spreadsheetId, ranges: ['Chips!A1:O6'], includeGridData: true }, { quiet: true });
    const block = got.sheets.find((s) => s.title === 'Chips').data[0];
    const withRule = (block.rowData ?? []).flatMap((row) => row.values ?? []).filter((cell) => cell.dataValidation).length;
    log('read Chips!A1:O6 after the clears', { rows: (block.rowData ?? []).length, cellsWithDataValidation: withRule });
    check('clear', 'no cell of Chips!A1:O6 carries data validation', withRule === 0);
  }
} catch (e) {
  check('cleanup', 'the pass ran to the end', false, String(e?.stack ?? e));
} finally {
  // ---- Teardown: delete the spreadsheet the pass created, and show it gone.
  try {
    if (spreadsheetId) {
      const del = await attempt(drive, 'delete_file', { fileId: spreadsheetId });
      deleted = del.ok;
      check('cleanup', 'the spreadsheet the pass created is deleted', del.ok, del.error);
      const gone = await attempt(drive, 'get_file_metadata', { fileId: spreadsheetId });
      check('cleanup', 'get_file_metadata on it now fails', !gone.ok);
    }
    const after = await call(drive, 'search_files', { query: SEARCH }, { quiet: true });
    log('after', { query: SEARCH, files: after.files.length });
    check('cleanup', 'no proof-413 file is left in the account', after.files.length === 0);
  } catch (e) {
    check('cleanup', 'teardown completed', false, String(e?.stack ?? e));
  }
  let ok = 0;
  let fail = 0;
  for (const t of Object.values(tally)) { ok += t.ok; fail += t.fail; }
  log('tally', { ...tally, total: { ok, fail }, spreadsheetDeleted: deleted });
  await sheets?.client.close().catch(() => {});
  await drive?.client.close().catch(() => {});
  process.exit(fail === 0 ? 0 : 1);
}
