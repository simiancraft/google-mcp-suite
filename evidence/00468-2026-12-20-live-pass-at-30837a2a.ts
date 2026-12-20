// Live pass for update_spreadsheet on a disposable spreadsheet (test account only).
// Run: bun run <this file> <repo root>, with the checkout at the commit under proof.
// It needs a stored token for a disposable test account (authorizedClient('agents')).
// Everything it creates it deletes; it logs no header, token, or account address.
// The steps are those of 00468-2026-12-20-live-pass.ts; only the imports changed, from
// placeholder paths to the repo root given as an argument.
const repo = process.argv[2];
if (!repo) throw new Error('usage: bun run live-pass.ts <repo root>');
const { sheets_v4 } = await import(`${repo}/node_modules/@googleapis/sheets/build/v4.js`);
const { authorizedClient } = await import(`${repo}/src/auth/oauth.ts`);
const { callOperation } = await import(`${repo}/src/lib/server.ts`);
const { update_spreadsheet } = await import(`${repo}/src/sheets/tools/update_spreadsheet/index.ts`);

const auth = await authorizedClient('agents');
type Wire = { method: string; path: string; body: unknown };
let wire: Wire[] = [];
const sheets = new sheets_v4.Sheets({
  auth,
  fetchImplementation: (input: any, init: any) => {
    const url = new URL(String(input));
    wire.push({ method: init?.method ?? 'GET', path: url.pathname + url.search, body: init?.body ? JSON.parse(String(init.body)) : null });
    return fetch(input, init);
  },
});
const registry = { update_spreadsheet } as any;
const say = (s: string) => console.log(s);
const j = (v: unknown) => JSON.stringify(v);
let n = 0;

async function call(label: string, args: Record<string, unknown>) {
  wire = [];
  const out: any = await callOperation(registry, sheets, 'update_spreadsheet', args);
  say('\n### ' + ++n + '. ' + label);
  say('arguments: ' + j(args));
  say('requests sent to Google: ' + wire.length);
  for (const w of wire) say('  ' + w.method + ' ' + w.path + '\n  body: ' + j(w.body));
  if (out.isError) say('result: isError, content ' + j(out.content));
  else say('result: structuredContent ' + j(out.structuredContent));
  return out;
}
async function rest(method: string, url: string) {
  try {
    const r = await auth.request({ url, method });
    return { status: r.status, data: r.data as any };
  } catch (e: any) {
    return { status: e?.response?.status ?? e?.status ?? null, data: { error: e?.message } as any };
  }
}
async function state(id: string) {
  const { data } = await rest('GET', 'https://sheets.googleapis.com/v4/spreadsheets/' + id + '?fields=properties.title,sheets.properties(sheetId,title,index,gridProperties(rowCount))');
  return { title: data.properties?.title, sheets: (data.sheets ?? []).map((s: any) => s.properties.sheetId + ':' + s.properties.title + ':rows=' + s.properties.gridProperties?.rowCount) };
}

say('# update_spreadsheet live pass');
say('captured: ' + new Date().toISOString() + '; account: the dedicated test account; client: @googleapis/sheets through update_spreadsheet via callOperation with a one-entry registry');
const created = await sheets.spreadsheets.create({ requestBody: { properties: { title: 'proof-468 disposable' } }, fields: 'spreadsheetId' });
const id = created.data.spreadsheetId as string;
say('created disposable spreadsheet ' + id);
try {
  say('state: ' + j(await state(id)));

  await call('one empty request object', { spreadsheetId: id, requests: [{}] });
  await call('an empty object followed by a valid addSheet (atomicity)', { spreadsheetId: id, requests: [{}, { addSheet: { properties: { title: 'must-not-exist' } } }] });
  say('state after: ' + j(await state(id)));
  await call('a valid addSheet followed by a misspelled kind (atomicity, valid edit first)', { spreadsheetId: id, requests: [{ addSheet: { properties: { title: 'must-not-exist-2' } } }, { insertDimention: { range: { sheetId: 0 } } }] });
  say('state after: ' + j(await state(id)));
  await call('an empty requests array', { spreadsheetId: id, requests: [] });
  await call('a nested typo (startIndx)', { spreadsheetId: id, requests: [{ insertDimension: { range: { sheetId: 0, dimension: 'ROWS', startIndx: 1, endIndex: 3 } } }] });
  await call('two kinds in one item', { spreadsheetId: id, requests: [{ deleteSheet: { sheetId: 1 }, addSheet: {} }] });
  say('state after the rejected calls: ' + j(await state(id)));

  await call('a mixed ordered batch without write control: curated kinds, an uncurated kind (addTable), a criteria map, and later requests that depend on an earlier one', {
    spreadsheetId: id,
    requests: [
      { insertDimension: { range: { sheetId: 0, dimension: 'ROWS', startIndex: 1, endIndex: 3 }, inheritFromBefore: true } },
      { addSheet: { properties: { sheetId: 468, title: 'made-by-request-2' } } },
      { addTable: { table: { name: 'Orders', range: { sheetId: 468, startRowIndex: 0, endRowIndex: 5, startColumnIndex: 0, endColumnIndex: 2 }, columnProperties: [{ columnIndex: 0, columnName: 'Item', columnType: 'TEXT' }, { columnIndex: 1, columnName: 'Qty', columnType: 'DOUBLE' }] } } },
      { setBasicFilter: { filter: { range: { sheetId: 0, startRowIndex: 0, endRowIndex: 10, startColumnIndex: 0, endColumnIndex: 4 }, criteria: { '0': { hiddenValues: ['x'] }, '3': { condition: { type: 'NOT_BLANK' } } } } } },
      { duplicateSheet: { sourceSheetId: 468, newSheetName: 'copy-of-request-2' } },
    ],
  });
  say('state after: ' + j(await state(id)));

  say('\n## Write control: what reaches Google, and what Google does with it');
  await call('write control naming a made-up revision ID, with a title change', { spreadsheetId: id, requests: [{ updateSpreadsheetProperties: { properties: { title: 'proof-468 after made-up revision' }, fields: 'title' } }], writeControl: { requiredRevisionId: 'bogus-revision-id' } });
  say('state after: ' + j(await state(id)));
  await call('an empty write control object, with a title change', { spreadsheetId: id, requests: [{ updateSpreadsheetProperties: { properties: { title: 'proof-468 after empty control' }, fields: 'title' } }], writeControl: {} });
  say('state after: ' + j(await state(id)));
  await call('a misspelled wrapper key (writeControll), refused locally', { spreadsheetId: id, requests: [{ updateSpreadsheetProperties: { properties: { title: 'must-not-apply' }, fields: 'title' } }], writeControll: { requiredRevisionId: 'x' } });
  await call('a misspelled control member (requiredRevisionID), refused locally', { spreadsheetId: id, requests: [{ updateSpreadsheetProperties: { properties: { title: 'must-not-apply' }, fields: 'title' } }], writeControl: { requiredRevisionID: 'x' } });
  say('state after: ' + j(await state(id)));

  say('\n## Search for a real Sheets revision ID (read-only)');
  const full = await rest('GET', 'https://sheets.googleapis.com/v4/spreadsheets/' + id + '?fields=*');
  say('spreadsheets.get fields=* top-level keys: ' + j(Object.keys(full.data)));
  const meta = await rest('GET', 'https://www.googleapis.com/drive/v3/files/' + id + '?fields=headRevisionId,version,mimeType');
  say('drive files.get headRevisionId,version,mimeType: ' + meta.status + ' ' + j(meta.data));
  const revs = await rest('GET', 'https://www.googleapis.com/drive/v3/files/' + id + '/revisions?fields=revisions(id)');
  say('drive revisions.list ids: ' + revs.status + ' ' + j(revs.data));
  const driveIds: string[] = (revs.data.revisions ?? []).map((r: any) => String(r.id));
  const latest = driveIds[driveIds.length - 1];
  const oldest = driveIds[0];
  if (latest) {
    await call('write control naming the newest Drive revision id (' + latest + '), with a title change', { spreadsheetId: id, requests: [{ updateSpreadsheetProperties: { properties: { title: 'proof-468 after drive newest' }, fields: 'title' } }], writeControl: { requiredRevisionId: latest } });
    say('state after: ' + j(await state(id)));
  }
  if (oldest && oldest !== latest) {
    await call('write control naming the oldest Drive revision id (' + oldest + '), with a title change', { spreadsheetId: id, requests: [{ updateSpreadsheetProperties: { properties: { title: 'proof-468 after drive oldest' }, fields: 'title' } }], writeControl: { requiredRevisionId: oldest } });
    say('state after: ' + j(await state(id)));
  }
  if (meta.data.version) {
    await call('write control naming the Drive file version (' + meta.data.version + '), with a title change', { spreadsheetId: id, requests: [{ updateSpreadsheetProperties: { properties: { title: 'proof-468 after drive version' }, fields: 'title' } }], writeControl: { requiredRevisionId: String(meta.data.version) } });
    say('state after: ' + j(await state(id)));
  }
} finally {
  say('\n## Cleanup');
  const del = await rest('DELETE', 'https://www.googleapis.com/drive/v3/files/' + id);
  say('drive files.delete ' + id + ': ' + del.status);
  const gone = await rest('GET', 'https://www.googleapis.com/drive/v3/files/' + id + '?fields=id,trashed');
  say('drive files.get afterwards: ' + gone.status + ' ' + j(gone.data));
}
