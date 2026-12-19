// Runs the built list_calendar_entries handler (input parsed by its built schema first) through
// the real @googleapis/calendar client, with its rootUrl pointed at a local fake of
// calendarList.list, and prints every HTTP request the client actually sent.
// Run from the checkout root after `bun run build`: node http-requests.mjs <port>
// Nothing here reaches Google: the client has a fake access token and a loopback rootUrl.
// The fake's answers (including the 410) are scripted here; they are not Google's.
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const port = Number(process.argv[2]);
const require = createRequire(path.resolve('package.json'));
const { calendar, auth } = require('@googleapis/calendar');
const load = (file) => import(pathToFileURL(path.resolve(file)).href);
const { handler } = await load('dist/calendar/methods/list_calendar_entries/handler.js');
const { schema } = await load('dist/calendar/methods/list_calendar_entries/schema.js');

// The fake account: two calendars on a two-page full read; then a two-page delta holding a
// hidden entry, a removed entry, and a renamed entry; then nothing.
const pages = {
  '|': { items: [{ id: 'home', primary: true, accessRole: 'owner' }], nextPageToken: 'full-2' },
  '|full-2': { items: [{ id: 'work', accessRole: 'writer' }], nextSyncToken: 'sync-1' },
  'sync-1|': { items: [{ id: 'hidden', hidden: true }, { id: 'removed', deleted: true }], nextPageToken: 'delta-2' },
  'sync-1|delta-2': { items: [{ id: 'work', summaryOverride: 'Office' }], nextSyncToken: 'sync-2' },
  'sync-2|': { nextSyncToken: 'sync-3' },
};
let log = [];
const fake = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://fake');
  log.push(`${req.method} ${url.pathname}${url.search}`);
  const send = (status, json) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(json));
  };
  const syncToken = url.searchParams.get('syncToken') ?? '';
  if (syncToken === 'expired') {
    return send(410, {
      error: {
        code: 410,
        message: 'Sync token is no longer valid, a full sync is required.',
        errors: [{ domain: 'calendar', reason: 'fullSyncRequired', message: 'Sync token is no longer valid, a full sync is required.' }],
      },
    });
  }
  const page = pages[`${syncToken}|${url.searchParams.get('pageToken') ?? ''}`];
  // A token-free read with filters: answer an empty first page.
  return send(200, page ?? {});
});
await new Promise((resolve) => fake.listen(port, '127.0.0.1', resolve));

const oauth = new auth.OAuth2();
oauth.setCredentials({ access_token: 'fake' });
const client = calendar({ version: 'v3', auth: oauth, rootUrl: `http://127.0.0.1:${port}/` });

const out = { steps: [] };
const read = async (step, args) => {
  log = [];
  let outcome;
  try {
    const result = await handler(client, schema.input.parse(args));
    outcome = { result, outputSchemaAccepts: schema.output.safeParse(result).success };
  } catch (error) {
    outcome = { thrown: error.message, status: error.status };
  }
  out.steps.push({ step, arguments: args, httpRequests: log, ...outcome });
  return outcome.result;
};

const fullFirst = await read('full read, page 1', {});
const fullLast = await read('full read, last page (pageToken from page 1)', { pageToken: fullFirst.nextPageToken });
const deltaFirst = await read('delta, page 1 (syncToken from the full read)', { syncToken: fullLast.nextSyncToken });
const deltaLast = await read('delta, last page (same syncToken, pageToken from delta page 1)', {
  syncToken: fullLast.nextSyncToken,
  pageToken: deltaFirst.nextPageToken,
});
await read('empty delta (syncToken from the delta)', { syncToken: deltaLast.nextSyncToken });
await read('delta with page size and explicit true flags', {
  syncToken: 'sync-2',
  maxResults: 50,
  showDeleted: true,
  showHidden: true,
});
await read('read without syncToken, every filter set, flags explicitly false', {
  maxResults: 250,
  minAccessRole: 'reader',
  showDeleted: false,
  showHidden: false,
  showOwnOrganizationOnly: false,
});
await read('delta from a token the fake calls expired (scripted 410)', { syncToken: 'expired' });
for (const conflict of [
  { minAccessRole: 'reader' },
  { showOwnOrganizationOnly: true },
  { showOwnOrganizationOnly: false },
  { showDeleted: false },
  { showHidden: false },
]) {
  await read('refused by the input schema; no HTTP request is sent', { syncToken: 'sync-1', ...conflict });
}
fake.close();
console.log(JSON.stringify(out, null, 2));
