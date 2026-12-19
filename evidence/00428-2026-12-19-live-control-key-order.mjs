// Explains the one failed control in live run 2: is a string comparison of the
// projection against the served result sensitive to key order alone?
// Usage: node key-order-check.mjs <built-checkout-of-the-head>
import { isDeepStrictEqual } from 'node:util';
const [head] = process.argv.slice(2);
const { schema } = await import(`${head}/dist/sheets/methods/get_spreadsheet_by_data_filter/schema.js`);
const { projectSpreadsheet } = await import(`${head}/dist/sheets/lib/spreadsheet.js`);
const raw = (merges) => ({ spreadsheetId: 'S', sheets: [{ properties: { sheetId: 1, title: 'x', index: 0 }, ...(merges && { merges: [{ sheetId: 1, startRowIndex: 0, endRowIndex: 2 }] }), data: [{ rowData: [{ values: [{ formattedValue: 'v' }] }] }] }] });
for (const merges of [false, true]) {
  const projected = projectSpreadsheet(raw(merges), false, true);
  const served = schema.output.parse(projected);
  console.log(`merges present: ${merges}`);
  console.log('  projection sheet keys:', JSON.stringify(Object.keys(projected.sheets[0])));
  console.log('  parsed sheet keys:    ', JSON.stringify(Object.keys(served.sheets[0])));
  console.log('  equal as strings:', JSON.stringify(projected) === JSON.stringify(served), ' equal as values:', isDeepStrictEqual(JSON.parse(JSON.stringify(projected)), JSON.parse(JSON.stringify(served))));
}
