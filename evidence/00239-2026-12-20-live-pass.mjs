// Live pass through the built stdio servers on a disposable spreadsheet (a dedicated test account
// only). An MCP client speaks to `node <checkout>/dist/sheets/index.js` at the head and at the
// base; every read under proof is a tools/call on the served surface. Beside each tool call the
// driver makes its own REST spreadsheets.get with the query written out by hand below, and
// compares the two answers whole. The spreadsheet is created by the pass (create_spreadsheet) and
// permanently deleted by it at the end (the built Drive server's delete_file, then reads through
// Drive and Sheets that must fail). It logs no header, token, or account address; comment authors
// are redacted from everything printed.
// Run: GOOGLE_MCP_ACCOUNT=<test account label> node live-pass.mjs <head checkout> <base checkout>
// Both checkouts must be built (`bun run build`).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const [head, base] = process.argv.slice(2);
if (!head || !base || !process.env.GOOGLE_MCP_ACCOUNT) throw new Error('usage: GOOGLE_MCP_ACCOUNT=<label> node live-pass.mjs <head checkout> <base checkout>');
const { Client } = await import(`${head}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${head}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const { authorizedClient } = await import(`${head}/dist/auth/oauth.js`);
const { sheets_v4 } = await import(`${head}/node_modules/@googleapis/sheets/build/v4.js`);

const say = (s = '') => console.log(s);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const canon = (value) =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v,
  );
// What is printed: comment authors (a display name and a user ID) are replaced.
const red = (value) => JSON.stringify(value, (key, v) => (key === 'author' ? '(redacted)' : v));
const commit = (checkout) => execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim();
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  say(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
  return ok;
};

async function connect(checkout, service) {
  const transport = new StdioClientTransport({ command: 'node', args: [`${checkout}/dist/${service}/index.js`], env: process.env, stderr: 'pipe' });
  const client = new Client({ name: 'live-pass', version: '0' }, { capabilities: {} });
  await client.connect(transport);
  return client;
}
let n = 0;
/** One tools/call, printed. `print` chooses how much of a successful result is shown. */
async function call(client, label, name, args, print = (s) => red(s)) {
  const out = await client.callTool({ name, arguments: args });
  say(`\n### ${++n}. ${label}`);
  say(`tools/call ${name}`);
  say(`arguments: ${JSON.stringify(args)}`);
  if (out.isError) say(`result: isError true, content ${JSON.stringify(out.content)}`);
  else say(`result: structuredContent ${print(out.structuredContent)}`);
  return out;
}
/** A grid readout small enough to print: each block's position and its formatted values. */
const grid = (content) =>
  (content.sheets ?? []).map((sheet) => ({
    title: sheet.properties?.title,
    blocks: (sheet.data ?? []).map((block) => ({
      startRow: block.startRow,
      startColumn: block.startColumn,
      formatted: (block.rowData ?? []).map((row) => (row.values ?? []).map((cell) => cell.formattedValue ?? null)),
    })),
  }));
const outline = (s) => {
  const c = s.content ?? {};
  return `content with keys ${JSON.stringify(Object.keys(c))}; ${JSON.stringify(canon(c).length)} characters of canonical JSON, sha256 ${sha256(canon(c))}; per sheet: ${JSON.stringify((c.sheets ?? []).map((sheet) => ({ title: sheet.properties?.title, keys: Object.keys(sheet) })))}`;
};
const gridOutline = (s) => `${outline(s)}\n  grid: ${JSON.stringify(grid(s.content ?? {}))}`;

const headSheets = await connect(head, 'sheets');
const baseSheets = await connect(base, 'sheets');
// A direct REST client for the reference reads, authorized the way the server authorizes.
const rest = new sheets_v4.Sheets({ auth: await authorizedClient(process.env.GOOGLE_MCP_ACCOUNT) });
/** The tool's answer against the driver's own REST read with `query`. */
async function sameAsRest(out, id, query) {
  const { data } = await rest.spreadsheets.get({ spreadsheetId: id, ...query });
  say(`reference: REST spreadsheets.get with query ${JSON.stringify(query)}`);
  return check('content equals the REST resource for that query, whole', !out.isError && canon(out.structuredContent?.content) === canon(data), `(sha256 ${sha256(canon(data))})`);
}

say('# Live pass: get_spreadsheet (the tool) and rest_get_spreadsheet (the renamed method) through the built Sheets stdio server');
say(`captured: ${new Date().toISOString()}; head ${commit(head)}; base ${commit(base)}; account: the dedicated test account; transport: MCP over stdio to node dist/sheets/index.js`);
// tools/list first: after it the MCP client validates every structured result against the
// listed output schema and throws on a mismatch.
const listed = (await headSheets.listTools()).tools;
const listedBase = (await baseSheets.listTools()).tools;
say(`head tools/list: ${listed.length} entries; get_spreadsheet ${listed.filter((t) => t.name === 'get_spreadsheet').length}; rest_get_spreadsheet ${listed.filter((t) => t.name === 'rest_get_spreadsheet').length}`);
say(`base tools/list: ${listedBase.length} entries; get_spreadsheet ${listedBase.filter((t) => t.name === 'get_spreadsheet').length}; rest_get_spreadsheet ${listedBase.filter((t) => t.name === 'rest_get_spreadsheet').length}`);
say('Every structured result below was validated by the MCP client against the output schema the server listed.');

const created = await headSheets.callTool({ name: 'create_spreadsheet', arguments: { title: 'proof-239 disposable', sheets: [{ title: 'Q3' }, { title: 'Notes' }] } });
const id = created.structuredContent?.spreadsheetId;
if (!id) throw new Error(`create_spreadsheet failed: ${JSON.stringify(created.content)}`);
const q3 = created.structuredContent.sheets[0].sheetId;
say(`\ncreated disposable spreadsheet ${id} with sheets Q3 and Notes (create_spreadsheet)`);
let drive;
try {
  say('\n## Setup: cells and one comment thread');
  await call(headSheets, 'cells on Q3', 'update_values', { spreadsheetId: id, range: 'Q3!A1:C3', valueInputOption: 'USER_ENTERED', values: [['Item', 'Qty', 'Note'], ['Widget', 3, 'check'], ['Gadget', 5, 'last']] });
  await call(headSheets, 'cells on Notes', 'update_values', { spreadsheetId: id, range: 'Notes!A1:A2', valueInputOption: 'USER_ENTERED', values: [['Draft'], ['Second']] });
  const comment = await call(headSheets, 'a comment thread anchored to Q3!B2', 'insert_comment', { spreadsheetId: id, coordinate: { sheetId: q3, rowIndex: 1, columnIndex: 1 }, content: 'proof-239 comment thread' });
  const commentId = comment.structuredContent?.commentId;
  const anchorId = comment.structuredContent?.anchorId;

  say('\n## A. Default metadata');
  const plain = await call(headSheets, 'the ID alone', 'get_spreadsheet', { spreadsheetId: id }, outline);
  await sameAsRest(plain, id, {});
  const c0 = plain.structuredContent?.content ?? {};
  say(`content.properties.title ${JSON.stringify(c0.properties?.title)}; sheets ${JSON.stringify((c0.sheets ?? []).map((s) => `${s.properties?.index}:${s.properties?.sheetId}:${s.properties?.title}`))}`);
  check('the result is { content } and nothing else', canon(Object.keys(plain.structuredContent ?? {})) === '["content"]');
  check('content is the REST resource: spreadsheetId, properties.title, and each sheet under properties', c0.spreadsheetId === id && c0.properties?.title === 'proof-239 disposable' && c0.sheets?.length === 2 && c0.sheets.every((s) => typeof s.properties?.sheetId === 'number'));
  check('no grid data: no sheet carries data', (c0.sheets ?? []).every((s) => !('data' in s)));
  check('no comments: content has no comments and no sheet has commentAnchors', !('comments' in c0) && (c0.sheets ?? []).every((s) => !('commentAnchors' in s)));
  const falses = await call(headSheets, 'includeGridData false and commentsIncluded false, given explicitly', 'get_spreadsheet', { spreadsheetId: id, includeGridData: false, commentsIncluded: false }, outline);
  check('the same content as the ID alone', canon(falses.structuredContent) === canon(plain.structuredContent));
  const emptyMask = await call(headSheets, 'an empty fields list', 'get_spreadsheet', { spreadsheetId: id, fields: [] }, outline);
  check('the same content as the ID alone (an empty list is no mask)', canon(emptyMask.structuredContent) === canon(plain.structuredContent));

  say('\n## B. Grid data and ranges');
  const ranges = ['Q3!C3', 'Q3!A1:B2', 'Notes!A1'];
  const ranged = await call(headSheets, 'grid data for three ranges, two on one sheet, out of sheet order', 'get_spreadsheet', { spreadsheetId: id, includeGridData: true, ranges }, gridOutline);
  await sameAsRest(ranged, id, { includeGridData: true, ranges });
  const g1 = grid(ranged.structuredContent?.content ?? {});
  check('Q3 carries one block per requested range, in request order (C3 first, then A1:B2); Notes carries one', canon(g1) === canon([{ title: 'Q3', blocks: [{ startRow: 2, startColumn: 2, formatted: [['last']] }, { formatted: [['Item', 'Qty'], ['Widget', '3']] }] }, { title: 'Notes', blocks: [{ formatted: [['Draft']] }] }]));
  const cell = ranged.structuredContent?.content?.sheets?.[0]?.data?.[1]?.rowData?.[1]?.values?.[1] ?? {};
  say(`one cell as returned (Q3!B2), keys: ${JSON.stringify(Object.keys(cell))}; userEnteredValue ${JSON.stringify(cell.userEnteredValue)}; effectiveValue ${JSON.stringify(cell.effectiveValue)}`);
  check('cells are REST CellData, unprojected (userEnteredValue, effectiveValue, formattedValue, and effectiveFormat present)', ['userEnteredValue', 'effectiveValue', 'formattedValue', 'effectiveFormat'].every((k) => k in cell));
  const bounded = await call(headSheets, 'a range without grid data', 'get_spreadsheet', { spreadsheetId: id, ranges: ['Notes!A1'] }, outline);
  await sameAsRest(bounded, id, { ranges: ['Notes!A1'] });
  const bs = bounded.structuredContent?.content?.sheets ?? [];
  check('only the sheet the range intersects is returned, without data', bs.length === 1 && bs[0].properties?.title === 'Notes' && !('data' in bs[0]));
  const whole = await call(headSheets, 'grid data with no ranges', 'get_spreadsheet', { spreadsheetId: id, includeGridData: true }, gridOutline);
  await sameAsRest(whole, id, { includeGridData: true });
  const g2 = grid(whole.structuredContent?.content ?? {});
  check('each sheet carries one block holding all its entered cells', canon(g2) === canon([{ title: 'Q3', blocks: [{ formatted: [['Item', 'Qty', 'Note'], ['Widget', '3', 'check'], ['Gadget', '5', 'last']] }] }, { title: 'Notes', blocks: [{ formatted: [['Draft'], ['Second']] }] }]));

  say('\n## C. A selective field mask');
  const mask = ['sheets.properties.title', 'sheets.data.rowData.values.formattedValue'];
  const masked = await call(headSheets, 'a two-path mask with includeGridData true', 'get_spreadsheet', { spreadsheetId: id, fields: mask, includeGridData: true });
  await sameAsRest(masked, id, { includeGridData: true, fields: mask.join(',') });
  const mc = masked.structuredContent?.content ?? {};
  check('content holds only what the mask names: sheets[].properties.title and sheets[].data[].rowData[].values[].formattedValue', canon(mc) === canon({ sheets: [{ properties: { title: 'Q3' }, data: [{ rowData: [{ values: [{ formattedValue: 'Item' }, { formattedValue: 'Qty' }, { formattedValue: 'Note' }] }, { values: [{ formattedValue: 'Widget' }, { formattedValue: '3' }, { formattedValue: 'check' }] }, { values: [{ formattedValue: 'Gadget' }, { formattedValue: '5' }, { formattedValue: 'last' }] }] }] }, { properties: { title: 'Notes' }, data: [{ rowData: [{ values: [{ formattedValue: 'Draft' }] }, { values: [{ formattedValue: 'Second' }] }] }] }] }));
  const maskedNoFlag = await call(headSheets, 'the same mask without includeGridData', 'get_spreadsheet', { spreadsheetId: id, fields: mask });
  check('the same content with and without the flag: beside a mask the mask decides', canon(maskedNoFlag.structuredContent) === canon(masked.structuredContent));
  const maskNoData = await call(headSheets, 'a mask that names no sheets.data path, with includeGridData true', 'get_spreadsheet', { spreadsheetId: id, fields: ['sheets.properties.title'], includeGridData: true });
  await sameAsRest(maskNoData, id, { includeGridData: true, fields: 'sheets.properties.title' });
  check('no cells are returned: REST ignores includeGridData beside a mask', canon(maskNoData.structuredContent?.content) === canon({ sheets: [{ properties: { title: 'Q3' } }, { properties: { title: 'Notes' } }] }));
  const maskRange = await call(headSheets, 'a mask together with a range', 'get_spreadsheet', { spreadsheetId: id, fields: ['sheets.properties.title', 'sheets.data.startRow', 'sheets.data.startColumn', 'sheets.data.rowData.values.formattedValue'], ranges: ['Q3!B2:C3'] });
  await sameAsRest(maskRange, id, { ranges: ['Q3!B2:C3'], fields: 'sheets.properties.title,sheets.data.startRow,sheets.data.startColumn,sheets.data.rowData.values.formattedValue' });
  check('the block of the requested range, at its position, with only the masked cell field', canon(maskRange.structuredContent?.content) === canon({ sheets: [{ properties: { title: 'Q3' }, data: [{ startRow: 1, startColumn: 1, rowData: [{ values: [{ formattedValue: '3' }, { formattedValue: 'check' }] }, { values: [{ formattedValue: '5' }, { formattedValue: 'last' }] }] }] }] }));

  say('\n## D. Comments');
  const withComments = await call(headSheets, 'commentsIncluded true, no mask', 'get_spreadsheet', { spreadsheetId: id, commentsIncluded: true }, (s) => `${outline(s)}\n  content.comments: ${red(s.content?.comments)}\n  commentAnchors per sheet: ${red((s.content?.sheets ?? []).map((sheet) => ({ title: sheet.properties?.title, commentAnchors: sheet.commentAnchors })))}`);
  await sameAsRest(withComments, id, { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' });
  const cc = withComments.structuredContent?.content ?? {};
  const thread = (cc.comments ?? [])[0] ?? {};
  const anchors = cc.sheets?.[0]?.commentAnchors ?? [];
  check('content.comments holds the one thread the pass inserted (its commentId, anchorId, and text)', cc.comments?.length === 1 && thread.commentId === commentId && thread.anchorId === anchorId && thread.headPost?.content === 'proof-239 comment thread');
  check('Q3 carries the thread\'s anchor at B2 (row 1, column 1); Notes carries no anchor', anchors.length === 1 && anchors[0].anchorId === anchorId && anchors[0].range?.startRowIndex === 1 && anchors[0].range?.startColumnIndex === 1 && !(cc.sheets?.[1]?.commentAnchors?.length > 0));
  const { comments: _c, sheets: sheetsWith, ...restWith } = cc;
  const { sheets: sheetsPlain, ...restPlain } = c0;
  check('apart from comments and commentAnchors, the content equals the default read', canon(restWith) === canon(restPlain) && canon(sheetsWith.map(({ commentAnchors, ...s }) => s)) === canon(sheetsPlain));
  check('the default read above (no commentsIncluded) and the explicit false returned neither', !('comments' in c0) && !('comments' in (falses.structuredContent?.content ?? {})));
  const maskHides = await call(headSheets, 'commentsIncluded true with a mask that names no comment path', 'get_spreadsheet', { spreadsheetId: id, commentsIncluded: true, fields: ['sheets.properties.title'] });
  await sameAsRest(maskHides, id, { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED', fields: 'sheets.properties.title' });
  check('no comments and no anchors come back: the mask decides', canon(maskHides.structuredContent?.content) === canon({ sheets: [{ properties: { title: 'Q3' } }, { properties: { title: 'Notes' } }] }));
  const commentMask = ['comments', 'sheets.commentAnchors', 'sheets.properties.title'];
  const maskShows = await call(headSheets, 'commentsIncluded true with a mask that names comments and sheets.commentAnchors', 'get_spreadsheet', { spreadsheetId: id, commentsIncluded: true, fields: commentMask });
  await sameAsRest(maskShows, id, { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED', fields: commentMask.join(',') });
  const ms = maskShows.structuredContent?.content ?? {};
  check('the thread and its anchor come back through the mask', ms.comments?.[0]?.commentId === commentId && ms.sheets?.[0]?.commentAnchors?.[0]?.anchorId === anchorId && canon(Object.keys(ms).sort()) === '["comments","sheets"]');
  const maskAlone = await call(headSheets, 'the same mask without commentsIncluded (an observation; no served text states the outcome)', 'get_spreadsheet', { spreadsheetId: id, fields: commentMask });
  say(`observed: ${maskAlone.isError ? 'Google refuses the request (the tool error above); nothing is returned' : `answered; comments ${'comments' in (maskAlone.structuredContent?.content ?? {}) ? 'returned' : 'not returned'}`}`);
  const everything = await call(headSheets, 'comments, grid data, and a range together', 'get_spreadsheet', { spreadsheetId: id, commentsIncluded: true, includeGridData: true, ranges: ['Q3!A1:C3'] }, gridOutline);
  await sameAsRest(everything, id, { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED', includeGridData: true, ranges: ['Q3!A1:C3'] });
  const ec = everything.structuredContent?.content ?? {};
  check('one sheet, its cells, the thread, and the anchor in one read', ec.sheets?.length === 1 && ec.sheets[0].data?.[0]?.rowData?.length === 3 && ec.comments?.[0]?.commentId === commentId && ec.sheets[0].commentAnchors?.[0]?.anchorId === anchorId);

  say('\n## E. Refusals on the tool');
  const oldArg = await call(headSheets, 'the REST method\'s comment argument given to the tool', 'get_spreadsheet', { spreadsheetId: id, commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' });
  check('refused, naming commentsViewMode', oldArg.isError === true && JSON.stringify(oldArg.content).includes('commentsViewMode'));
  const stringMask = await call(headSheets, 'fields as one comma-separated string (REST\'s form), not a list', 'get_spreadsheet', { spreadsheetId: id, fields: 'sheets.properties.title' });
  check('refused, naming fields', stringMask.isError === true && JSON.stringify(stringMask.content).includes('fields'));
  const missing = await call(headSheets, 'no spreadsheetId', 'get_spreadsheet', {});
  check('refused, naming spreadsheetId', missing.isError === true && JSON.stringify(missing.content).includes('spreadsheetId'));
  const noSuch = await call(headSheets, 'a spreadsheet ID that does not exist', 'get_spreadsheet', { spreadsheetId: 'proof-239-no-such-spreadsheet' });
  check('Google\'s refusal comes back as a tool error', noSuch.isError === true && JSON.stringify(noSuch.content).includes('Requested entity was not found.'));
  const badRange = await call(headSheets, 'a range on a sheet that does not exist', 'get_spreadsheet', { spreadsheetId: id, ranges: ['NoSuchSheet!A1'] });
  check('Google\'s refusal comes back as a tool error', badRange.isError === true);
  const badMask = await call(headSheets, 'a mask path that does not exist', 'get_spreadsheet', { spreadsheetId: id, fields: ['sheets.noSuchField'] });
  check('Google\'s refusal comes back as a tool error', badMask.isError === true);

  say('\n## F. The former contract: get_spreadsheet at the base against rest_get_spreadsheet at the head, same arguments, same spreadsheet');
  const former = [
    ['the ID alone', { spreadsheetId: id }],
    ['grid data for three ranges', { spreadsheetId: id, ranges, includeGridData: true }],
    ['comments included', { spreadsheetId: id, commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' }],
    ['comments omitted, explicitly', { spreadsheetId: id, commentsViewMode: 'COMMENTS_VIEW_MODE_OMITTED' }],
    ['comments, grid data, and a range together', { spreadsheetId: id, ranges: ['Q3!A1:C3'], includeGridData: true, commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' }],
    ['a range without grid data', { spreadsheetId: id, ranges: ['Notes!A1'] }],
  ];
  let projection;
  for (const [label, args] of former) {
    const atBase = await baseSheets.callTool({ name: 'get_spreadsheet', arguments: args });
    const atHead = await headSheets.callTool({ name: 'rest_get_spreadsheet', arguments: args });
    projection ??= atHead.structuredContent;
    say(`\n### ${++n}. ${label}`);
    say(`arguments: ${JSON.stringify(args)}`);
    say(`base tools/call get_spreadsheet: isError ${atBase.isError === true}; ${canon(atBase.structuredContent).length} characters of canonical JSON, sha256 ${sha256(canon(atBase.structuredContent))}`);
    say(`head tools/call rest_get_spreadsheet: isError ${atHead.isError === true}; ${canon(atHead.structuredContent).length} characters of canonical JSON, sha256 ${sha256(canon(atHead.structuredContent))}`);
    check('the two structured results are identical', !atBase.isError && !atHead.isError && canon(atBase.structuredContent) === canon(atHead.structuredContent));
  }
  say(`\nthe projection for the ID alone (rest_get_spreadsheet at the head): ${red(projection)}`);
  check('the projection is flat where the tool is nested: sheets[].sheetId here, content.sheets[].properties.sheetId on the tool, the same IDs', canon((projection?.sheets ?? []).map((s) => s.sheetId)) === canon((c0.sheets ?? []).map((s) => s.properties.sheetId)) && !('content' in (projection ?? {})) && (projection?.sheets ?? []).every((s) => !('properties' in s)));
  const newArg = await call(headSheets, 'the tool\'s comment argument given to the method', 'rest_get_spreadsheet', { spreadsheetId: id, commentsIncluded: true });
  check('refused, naming commentsIncluded', newArg.isError === true && JSON.stringify(newArg.content).includes('commentsIncluded'));
  const newArgAtBase = await call(baseSheets, 'at the base, the tool\'s arguments given to get_spreadsheet (what a caller of the new contract would have met before this change)', 'get_spreadsheet', { spreadsheetId: id, fields: ['sheets.properties.title'], commentsIncluded: true });
  check('refused at the base', newArgAtBase.isError === true);
} finally {
  say('\n## Cleanup');
  drive = await connect(head, 'drive');
  const del = await drive.callTool({ name: 'delete_file', arguments: { fileId: id } });
  say(`drive delete_file ${id}: ${del.isError ? `isError ${JSON.stringify(del.content)}` : JSON.stringify(del.structuredContent)}`);
  const gone = await drive.callTool({ name: 'get_file_metadata', arguments: { fileId: id } });
  say(`drive get_file_metadata afterwards: ${gone.isError ? `isError ${JSON.stringify(gone.content)}` : `STILL PRESENT ${JSON.stringify(gone.structuredContent)}`}`);
  check('Drive no longer has the file', gone.isError === true);
  // The Sheets API can keep answering for a few seconds after Drive has deleted the file. Only
  // Google's not-found answer counts as gone; any other error is printed and the read repeated.
  const started = Date.now();
  let unreadable = false;
  for (let attempt = 1; attempt <= 20 && !unreadable; attempt++) {
    const again = await headSheets.callTool({ name: 'get_spreadsheet', arguments: { spreadsheetId: id } });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (again.isError && JSON.stringify(again.content).includes('Requested entity was not found.')) {
      unreadable = true;
      say(`sheets get_spreadsheet afterwards (read ${attempt}, ${seconds} s after Drive confirmed the delete): isError ${JSON.stringify(again.content)}`);
    } else {
      say(`sheets get_spreadsheet afterwards (read ${attempt}, ${seconds} s): ${again.isError ? `another error, reading again: ${JSON.stringify(again.content)}` : 'still readable'}`);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  check('Sheets answers not found for the spreadsheet', unreadable);
  await drive.close();
  await headSheets.close();
  await baseSheets.close();
}
say(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
