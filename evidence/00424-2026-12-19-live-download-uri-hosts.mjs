// Which host Drive names in a finished download's URI, and where that address leads, for the
// three kinds of file the README lists: a blob, a Google Workspace document, and Google Vids.
// The MCP tools do not return the URI, so this probe calls files.download and operations.get
// directly with the test account's client (the build's own dist/auth), prints only the host of
// each URI, and asks each address once without following redirects.
// Every fixture is made by this probe and permanently deleted by it.
// Usage: node live-download-uri-hosts.mjs <checkout with dist built from the head>
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [root] = process.argv.slice(2);
const at = (p) => pathToFileURL(path.join(root, p)).href;
const { authorizedClient } = await import(at('dist/auth/oauth.js'));
const { drive: driveClient } = await import(at('node_modules/@googleapis/drive/build/index.js'));
const auth = await authorizedClient('agents');
const drive = driveClient({ version: 'v3', auth });

const failures = [];
let passed = 0;
const check = (label, ok, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (ok) passed += 1;
  else failures.push(label);
};
/** The check the handler applies (src/drive/lib/download.ts, GOOGLE_HOST), restated here. */
const GOOGLE_HOST = /(?:^|\.)(?:google|googleapis)\.com$/;

const stamp = new Date().toISOString();
console.log(`# Download URI hosts, live, ${stamp}`);
console.log(`code under test: ${execFileSync('git', ['-C', root, 'rev-parse', 'HEAD']).toString().trim()} (its dist/auth client; node ${process.version})`);
console.log('account: the dedicated agent test account; every fixture is made and removed here');
console.log('printed: hosts, status codes, and content types only; no URI path, query, or token');

const existing = await drive.files.list({ q: "name contains 'issue-424'", fields: 'files(id)' });
if ((existing.data.files ?? []).length > 0) {
  console.log('A file titled issue-424 already exists; this probe makes nothing and stops.');
  process.exit(2);
}

const made = [];
try {
  const blob = await drive.files.create({ requestBody: { name: 'issue-424-hosts-blob.bin', mimeType: 'application/octet-stream' }, media: { mimeType: 'application/octet-stream', body: Readable.from([Buffer.from(`issue 424 host probe ${stamp}\n`)]) }, fields: 'id,mimeType' });
  made.push(blob.data.id);
  const doc = await drive.files.create({ requestBody: { name: 'issue-424-hosts-doc', mimeType: 'application/vnd.google-apps.document' }, media: { mimeType: 'text/plain', body: `issue 424 host probe ${stamp}\n` }, fields: 'id,mimeType' });
  made.push(doc.data.id);
  const sheet = await drive.files.create({ requestBody: { name: 'issue-424-hosts-sheet', mimeType: 'application/vnd.google-apps.spreadsheet' }, media: { mimeType: 'text/csv', body: 'issue,probe\n424,hosts\n' }, fields: 'id,mimeType' });
  made.push(sheet.data.id);
  const vid = await drive.files.create({ requestBody: { name: 'issue-424-hosts-vid', mimeType: 'application/vnd.google-apps.vid' }, fields: 'id,mimeType' });
  made.push(vid.data.id);
  const fixtures = [
    ['a blob', blob.data],
    ['a Google Doc', doc.data],
    ['a Google Sheet', sheet.data],
    ['a Google Vids file', vid.data],
  ];
  console.log(`\nfixtures: ${fixtures.map(([label, f]) => `${label} ${f.id} (${f.mimeType})`).join('; ')}`);

  const { token } = await auth.getAccessToken();
  for (const [label, file] of fixtures) {
    console.log(`\n## ${label}`);
    let { data: operation } = await drive.files.download({ fileId: file.id });
    let reads = 0;
    console.log(`files.download: done ${operation.done === true}; keys ${Object.keys(operation).sort().join(', ')}${operation.response ? `; response keys ${Object.keys(operation.response).sort().join(', ')}` : ''}`);
    while (operation.done !== true && reads < 8) {
      await delay(10_000);
      reads += 1;
      ({ data: operation } = await drive.operations.get({ name: operation.name }));
      console.log(`operations.get ${reads} (after 10 s): done ${operation.done === true}; keys ${Object.keys(operation).sort().join(', ')}`);
    }
    const uri = operation.response?.downloadUri;
    check('the operation finished with a download URI and no error', operation.done === true && typeof uri === 'string' && operation.error === undefined);
    if (typeof uri !== 'string') continue;
    const first = new URL(uri);
    console.log(`download URI: ${first.protocol}//${first.host}/...   (partialDownloadAllowed ${operation.response?.partialDownloadAllowed})`);
    check('it is HTTPS at a host the handler accepts (google.com or googleapis.com, or a host under them), with no port and no userinfo', first.protocol === 'https:' && GOOGLE_HOST.test(first.hostname) && first.port === '' && first.username === '', first.hostname);
    // One request per hop, never following: the token goes to the first address only, as the
    // handler sends it; later hops are asked without it, as node-fetch does across domains.
    let url = first;
    let headers = { authorization: `Bearer ${token}` };
    for (let hop = 1; hop <= 5; hop += 1) {
      const answer = await fetch(url, { headers, redirect: 'manual' });
      await answer.body?.cancel();
      const location = answer.headers.get('location');
      console.log(`hop ${hop}: GET ${url.protocol}//${url.host}/... ${headers.authorization ? 'with' : 'without'} the token -> ${answer.status}${location ? `, Location at ${new URL(location, url).host}` : `, content-type ${answer.headers.get('content-type')}`}`);
      if (!location) {
        check('the last hop answers 200', answer.status === 200, `${answer.status}`);
        break;
      }
      const next = new URL(location, url);
      const sameSite = next.hostname === url.hostname || next.hostname.endsWith(`.${url.hostname}`);
      if (!sameSite || next.protocol !== url.protocol) headers = {};
      url = next;
    }
  }
} finally {
  console.log('\n## Cleanup');
  for (const id of made) {
    await drive.files.delete({ fileId: id });
    const gone = await drive.files.get({ fileId: id, fields: 'id' }).then(() => false, (error) => error.status === 404 || error.code === 404);
    check(`${id} is deleted and reads back as not found`, gone);
  }
  const left = await drive.files.list({ q: "name contains 'issue-424'", fields: 'files(id)' });
  const leftTrashed = await drive.files.list({ q: "name contains 'issue-424' and trashed = true", fields: 'files(id)' });
  check('no file titled issue-424 remains, in or out of the trash', (left.data.files ?? []).length === 0 && (leftTrashed.data.files ?? []).length === 0);
}

console.log(`\n## ${failures.length === 0 ? `verdict PASS: ${passed} checks` : `verdict FAIL: ${failures.length} of ${passed + failures.length} checks failed`}`);
for (const failure of failures) console.log(`  failed: ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
