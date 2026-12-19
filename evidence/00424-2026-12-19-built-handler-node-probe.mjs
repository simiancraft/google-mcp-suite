// Drives the BUILT download_file and get_operation handlers (dist/, the published artifact) under
// Node through the transport production uses: a google-auth-library OAuth2Client with no
// fetchImplementation, so gaxios picks node-fetch and a 'stream' body is a Node Readable.
//
// Nothing in this script reaches Google. The client is given one https.Agent whose every
// connection, whatever host and port the request names, is made to a TLS server on 127.0.0.1 that
// this script starts, with a certificate made here for the hostnames used. Hostnames stay as the
// handler and node-fetch see them, so the host check and the redirect rules act on real names.
// Every host the client dials is recorded, and the credentials are made up.
//
// Usage: node built-handler-node-probe.mjs <checkout with dist built from the head> <port> <empty workdir>
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import https from 'node:https';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, portArg, workdir] = process.argv.slice(2);
const port = Number(portArg);
await rm(workdir, { recursive: true, force: true });
await mkdir(path.join(workdir, 'config'), { recursive: true });
await mkdir(path.join(workdir, 'files'), { recursive: true });
// The suite's config directory for this process is an empty directory made here.
process.env.GOOGLE_MCP_DIR = path.join(workdir, 'config');
delete process.env.GOOGLE_MCP_FILES_DIR;
delete process.env.GOOGLE_MCP_CLIENT_SECRET;
delete process.env.GOOGLE_MCP_TOKEN;
for (const name of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) delete process.env[name];

const at = (p) => pathToFileURL(path.join(root, p)).href;
const download = await import(at('dist/drive/methods/download_file/handler.js'));
const downloadSchema = (await import(at('dist/drive/methods/download_file/schema.js'))).schema;
const poll = await import(at('dist/drive/methods/get_operation/handler.js'));
const pollSchema = (await import(at('dist/drive/methods/get_operation/schema.js'))).schema;
const { OAuth2Client } = await import(at('node_modules/google-auth-library/build/src/index.js'));
const { drive: driveClient } = await import(at('node_modules/@googleapis/drive/build/index.js'));

const say = (...lines) => console.log(lines.join('\n').replaceAll(workdir, '<workdir>'));
const failures = [];
let passed = 0;
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (ok) passed += 1;
  else failures.push(label);
};
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- a certificate for the hostnames the cases use
const names = [
  'www.googleapis.com', 'oauth2.googleapis.com', 'storage.googleapis.com', 'docs.google.com',
  'sub.docs.google.com', 'docs.usercontent.google.com', 'doc-0c-9s-docs.googleusercontent.com',
  'evil.example',
];
execFileSync('openssl', [
  'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=issue-424-probe',
  '-keyout', path.join(workdir, 'key.pem'), '-out', path.join(workdir, 'cert.pem'),
  '-addext', `subjectAltName=${names.map((n) => `DNS:${n}`).join(',')}`,
], { stdio: 'ignore' });
const key = await readFile(path.join(workdir, 'key.pem'));
const cert = await readFile(path.join(workdir, 'cert.pem'));

// ---- content
const MIB = 1024 * 1024;
const CAP = 25 * MIB;
const blob = randomBytes(300_000);
const csv = Buffer.from('issue,probe\n424,local\n');
const video = Buffer.concat([Buffer.from('\0\0\0\x18ftypmp42'), randomBytes(5000)]);
const bigSize = 26 * MIB; // 27262976, the size the unit test streams
const bigChunk = randomBytes(256 * 1024);
const bigHash = createHash('sha256');
for (let sent = 0; sent < bigSize; sent += bigChunk.length) bigHash.update(bigChunk);
const bigSha = bigHash.digest('hex');
const hugeSize = 256 * MIB;

// ---- the local stand-in for every Google host
/** One entry per request the server received, in order. */
const served = [];
/** Operation answers by name; an array is consumed one answer per read. */
const operations = new Map();
/** Content answers by `host + path`. */
const content = new Map();
const operationAnswer = (name) => {
  const answers = operations.get(name);
  if (answers === undefined) return undefined;
  return answers.length > 1 ? answers.shift() : answers[0];
};
function pump(res, entry, total, chunk) {
  const write = () => {
    while (entry.sent < total && !res.destroyed) {
      const piece = chunk.subarray(0, Math.min(chunk.length, total - entry.sent));
      entry.sent += piece.length;
      if (!res.write(piece)) return res.once('drain', write);
    }
    if (!res.destroyed) res.end();
  };
  write();
}
const server = https.createServer({ key, cert }, (req, res) => {
  const host = req.headers.host;
  const url = new URL(req.url, `https://${host}`);
  const entry = { method: req.method, host, path: url.pathname, query: url.search, authorization: req.headers.authorization ?? null, sent: 0 };
  served.push(entry);
  const json = (status, body) => {
    entry.status = status;
    res.writeHead(status, { 'content-type': 'application/json; charset=UTF-8' });
    res.end(JSON.stringify(body));
  };
  if (host === 'oauth2.googleapis.com') return json(200, { access_token: 'refreshed-access', expires_in: 3600, token_type: 'Bearer' });
  if (host === 'www.googleapis.com' && req.method === 'POST' && /^\/drive\/v3\/files\/[^/]+\/download$/.test(url.pathname)) {
    const fileId = decodeURIComponent(url.pathname.split('/')[4]);
    const answer = operationAnswer(`start:${fileId}`);
    return answer ? json(200, answer) : json(404, { error: { code: 404, message: `File not found: ${fileId}.` } });
  }
  if (host === 'www.googleapis.com' && req.method === 'GET' && url.pathname.startsWith('/drive/v3/operations/')) {
    const name = decodeURIComponent(url.pathname.slice('/drive/v3/operations/'.length));
    const answer = operationAnswer(name);
    return answer ? json(200, answer) : json(404, { error: { code: 404, message: 'Operation not found.' } });
  }
  const answer = content.get(host + url.pathname);
  if (answer === undefined) return json(404, { error: 'no such fixture' });
  entry.kind = 'content';
  res.on('close', () => {
    entry.closed = true;
  });
  return answer(req, res, entry);
});
const body = (bytes, type) => (_req, res, entry) => {
  entry.status = 200;
  res.writeHead(200, { ...(type ? { 'content-type': type } : {}), 'content-length': bytes.length });
  entry.sent = bytes.length;
  res.end(bytes);
};
const status = (code) => (_req, res, entry) => {
  entry.status = code;
  res.writeHead(code, { 'content-type': 'text/plain' });
  res.end(`answer ${code}`);
};
const redirect = (location) => (_req, res, entry) => {
  entry.status = 302;
  res.writeHead(302, { location });
  res.end();
};
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

// ---- the client: the production classes, one agent that dials only this machine
const dialed = [];
class LocalAgent extends https.Agent {
  createConnection(options, callback) {
    dialed.push(`${options.host}:${options.port}`);
    return super.createConnection(
      { ...options, host: '127.0.0.1', port, ca: cert, servername: options.servername || options.host },
      callback,
    );
  }
}
const auth = new OAuth2Client({ clientId: 'probe-client', clientSecret: 'probe-secret', transporterOptions: { agent: new LocalAgent() } });
auth.setCredentials({ access_token: 'probe-access', refresh_token: 'probe-refresh', expiry_date: Date.now() + 3_600_000 });
const drive = driveClient({ version: 'v3', auth });

const files = path.join(workdir, 'files');
/** A fresh directory per case, so "nothing else was written" is a directory listing. */
let caseNumber = 0;
async function caseDir() {
  caseNumber += 1;
  const dir = path.join(files, `case-${String(caseNumber).padStart(2, '0')}`);
  await mkdir(dir, { recursive: true });
  return dir;
}
const done = (uri, extra = {}) => ({ done: true, metadata: { '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileMetadata' }, response: { '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileResponse', downloadUri: uri, partialDownloadAllowed: true, ...extra } });
const pending = { metadata: { '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileMetadata' } };

/** Run one handler call; print what it returned or threw and the requests the server saw for it. */
async function run(label, fn) {
  const from = served.length;
  const dialedFrom = dialed.length;
  let result;
  let error;
  try {
    result = await fn();
  } catch (thrown) {
    error = thrown;
  }
  // A destroyed response closes a moment after the handler returns.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const requests = served.slice(from);
  say(`> ${label}`);
  for (const r of requests) {
    say(`    ${r.method} https://${r.host}${r.path}${r.query}  authorization: ${r.authorization ?? 'none'}  -> ${r.status ?? 'cut'}${r.kind === 'content' ? `, ${r.sent} bytes sent` : ''}`);
  }
  say(error ? `< threw: ${error.message}` : `< ${JSON.stringify(result)}`);
  return { result, error, requests, dialed: dialed.slice(dialedFrom) };
}
const listing = async (dir) => (await readdir(dir)).sort();

say(`# Built download_file and get_operation handlers under Node, default transport, ${new Date().toISOString()}`);
say(`code under test: ${execFileSync('git', ['-C', root, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it)`);
say(`node ${process.version}; gaxios ${JSON.parse(await readFile(path.join(root, 'node_modules/gaxios/package.json'))).version}; node-fetch ${JSON.parse(await readFile(path.join(root, 'node_modules/node-fetch/package.json'))).version}; google-auth-library ${JSON.parse(await readFile(path.join(root, 'node_modules/google-auth-library/package.json'))).version}`);
say(`every connection is made to 127.0.0.1:${port}; the access token is the made-up string "probe-access"`);

// ===== 1
say('', '## 1. download_file: Drive answers with an operation that is already done (a blob)');
{
  const dir = await caseDir();
  const savePath = path.join(dir, 'blob.bin');
  operations.set('start:FILE-A', [{ name: 'operations/op-A', ...done('https://www.googleapis.com/download/drive/v3/files/FILE-A') }]);
  content.set('www.googleapis.com/download/drive/v3/files/FILE-A', body(blob, 'application/octet-stream'));
  const { result, error, requests } = await run(`download_file {fileId: FILE-A, savePath: ${savePath}}`, () => download.handler(drive, { fileId: 'FILE-A', savePath }));
  check('the call returned', error === undefined, error?.message);
  check('one files.download request, then one request for the content: two requests in all', requests.length === 2 && requests[0].method === 'POST' && requests[0].path === '/drive/v3/files/FILE-A/download' && requests[1].method === 'GET' && requests[1].path === '/download/drive/v3/files/FILE-A');
  check('files.download carries no mimeType and no revisionId when neither is given', requests[0]?.query === '', requests[0]?.query);
  check('both requests carry the account token', requests.every((r) => r.authorization === 'Bearer probe-access'));
  check('the result is exactly the operation name, done, and the receipt', same(result, { name: 'operations/op-A', done: true, file: { path: savePath, mimeType: 'application/octet-stream', size: blob.length } }));
  check('the result parses against the output schema', downloadSchema.output.safeParse(result).success);
  check('the saved bytes are the served bytes (sha256)', sha(await readFile(savePath)) === sha(blob), sha(blob).slice(0, 16));
  check('the directory holds the saved file and nothing else', same(await listing(dir), ['blob.bin']));
}

// ===== 2
say('', '## 2. download_file with mimeType and revisionId (a Google Workspace document, an earlier revision)');
{
  const dir = await caseDir();
  const savePath = path.join(dir, 'nested', 'sheet.csv');
  operations.set('start:FILE-B', [{ name: 'operations/op-B', ...done('https://docs.google.com/spreadsheets/export?id=FILE-B') }]);
  content.set('docs.google.com/spreadsheets/export', body(csv, 'text/csv; charset=utf-8'));
  const { result, requests } = await run('download_file {fileId: FILE-B, mimeType: text/csv, revisionId: R7, savePath: <a path whose parent does not exist>}', () => download.handler(drive, { fileId: 'FILE-B', mimeType: 'text/csv', revisionId: 'R7', savePath }));
  const query = new URLSearchParams(requests[0]?.query);
  check('files.download carries mimeType and revisionId', query.get('mimeType') === 'text/csv' && query.get('revisionId') === 'R7' && [...query.keys()].length === 2, requests[0]?.query);
  check("the receipt's mimeType is the content answer's type without its parameters", result?.file?.mimeType === 'text/csv', result?.file?.mimeType);
  check('the missing parent directory was made and the bytes are the served bytes', sha(await readFile(savePath)) === sha(csv));
  check('the result parses against the output schema', downloadSchema.output.safeParse(result).success);
}

// ===== 3
say('', '## 3. Pending, pending again, then done (a video): nothing is written until the operation is done');
{
  const dir = await caseDir();
  const savePath = path.join(dir, 'video.mp4');
  operations.set('start:FILE-C', [{ name: 'operations/op-C', ...pending }]);
  operations.set('operations/op-C', [
    { name: 'operations/op-C', ...pending },
    { name: 'operations/op-C', ...done('https://docs.usercontent.google.com/download?id=FILE-C') },
  ]);
  content.set('docs.usercontent.google.com/download', body(video, 'video/mp4'));
  const started = await run('download_file {fileId: FILE-C, savePath}', () => download.handler(drive, { fileId: 'FILE-C', savePath }));
  check('the start returns exactly { name, done: false }', same(started.result, { name: 'operations/op-C', done: false }));
  check('it made one request (files.download) and none for content', started.requests.length === 1 && started.requests[0].method === 'POST');
  check('nothing was written', same(await listing(dir), []));
  check('the pending result parses against the output schema', downloadSchema.output.safeParse(started.result).success);
  const first = await run('get_operation {name: operations/op-C, savePath}', () => poll.handler(drive, { name: 'operations/op-C', savePath }));
  check('the first read is still pending: { name, done: false }', same(first.result, { name: 'operations/op-C', done: false }));
  check('it made one request (operations.get) and none for content', first.requests.length === 1 && first.requests[0].method === 'GET' && first.requests[0].path.startsWith('/drive/v3/operations/'));
  check('nothing was written', same(await listing(dir), []));
  const second = await run('get_operation {name: operations/op-C, savePath}', () => poll.handler(drive, { name: 'operations/op-C', savePath }));
  check('the second read is done and carries the receipt', same(second.result, { name: 'operations/op-C', done: true, file: { path: savePath, mimeType: 'video/mp4', size: video.length } }));
  check('it made two requests: operations.get, then the content', second.requests.length === 2 && second.requests[1].host === 'docs.usercontent.google.com');
  check('the saved bytes are the served bytes', sha(await readFile(savePath)) === sha(video));
  check('the done result parses against the output schema', pollSchema.output.safeParse(second.result).success);
}

// ===== 4
say('', '## 4. A failed operation is a result, not a thrown error, and writes nothing');
{
  const dir = await caseDir();
  const savePath = path.join(dir, 'kept.txt');
  await writeFile(savePath, 'what the path held before');
  const failed = { name: 'operations/op-D', done: true, error: { code: 13, message: 'Internal error encountered.', details: [{ '@type': 'type.googleapis.com/google.rpc.DebugInfo', detail: 'x' }] } };
  operations.set('start:FILE-D', [failed]);
  operations.set('operations/op-D', [failed]);
  const started = await run('download_file {fileId: FILE-D, savePath: <an existing file>}', () => download.handler(drive, { fileId: 'FILE-D', savePath }));
  check('download_file returns { name, done: true, error: { code, message } }', same(started.result, { name: 'operations/op-D', done: true, error: { code: 13, message: 'Internal error encountered.' } }));
  check('no content request was made', started.requests.length === 1);
  const read = await run('get_operation {name: operations/op-D, savePath: <the same file>}', () => poll.handler(drive, { name: 'operations/op-D', savePath }));
  check('get_operation returns the same', same(read.result, started.result) && read.requests.length === 1);
  check('both parse against the output schema, with no file key', downloadSchema.output.safeParse(started.result).success && !('file' in started.result) && !('file' in read.result));
  check('the file at savePath is as it was, and nothing else is in the directory', (await readFile(savePath, 'utf8')) === 'what the path held before' && same(await listing(dir), ['kept.txt']));
}

// ===== 5
say('', '## 5. The content request is answered with something other than 200');
for (const code of [401, 403, 404, 500]) {
  const dir = await caseDir();
  const savePath = path.join(dir, 'kept.txt');
  await writeFile(savePath, 'what the path held before');
  operations.set(`operations/op-E${code}`, [{ name: `operations/op-E${code}`, ...done(`https://www.googleapis.com/download/answer-${code}`) }]);
  content.set(`www.googleapis.com/download/answer-${code}`, status(code));
  const { error, requests } = await run(`get_operation {name: operations/op-E${code}, savePath: <an existing file>}`, () => poll.handler(drive, { name: `operations/op-E${code}`, savePath }));
  check(`HTTP ${code}: the call throws, names the operation, and says get_operation tries again`, error?.message === `Operation operations/op-E${code} is done, but its content was not saved; get_operation with that name tries again. Drive answered the request for the content with HTTP ${code}.`);
  check(`HTTP ${code}: one operations.get and one content request; no token refresh and no second try`, requests.length === 2 && requests.filter((r) => r.host === 'oauth2.googleapis.com').length === 0);
  check(`HTTP ${code}: the file at savePath is as it was, and nothing else is in the directory`, (await readFile(savePath, 'utf8')) === 'what the path held before' && same(await listing(dir), ['kept.txt']));
}

// ===== 6
say('', '## 6. The content stops partway: the destination is as it was, and a second read saves it');
{
  const dir = await caseDir();
  const savePath = path.join(dir, 'kept.bin');
  await writeFile(savePath, 'what the path held before');
  operations.set('operations/op-F', [{ name: 'operations/op-F', ...done('https://www.googleapis.com/download/flaky') }]);
  let healthy = false;
  content.set('www.googleapis.com/download/flaky', (req, res, entry) => {
    if (healthy) return body(blob, 'application/octet-stream')(req, res, entry);
    entry.status = 200;
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': blob.length });
    res.write(blob.subarray(0, 100_000), () => {
      entry.sent = 100_000;
      res.destroy();
    });
  });
  const cut = await run('get_operation {name: operations/op-F, savePath: <an existing file>}  (the server sends 100000 of 300000 bytes and drops the connection)', () => poll.handler(drive, { name: 'operations/op-F', savePath }));
  check('the call throws', cut.error !== undefined);
  check('the error names the operation and says get_operation tries again', cut.error?.message.startsWith('Operation operations/op-F is done, but its content was not saved; get_operation with that name tries again. '));
  check('the error says the path is as it was', cut.error?.message.includes(`Saving to ${savePath} failed, and that path is as it was: `));
  check('the file at savePath still holds what it held', (await readFile(savePath, 'utf8')) === 'what the path held before');
  check('no partial file is left beside it', same(await listing(dir), ['kept.bin']), (await listing(dir)).join(', '));
  healthy = true;
  const retried = await run('get_operation {name: operations/op-F, savePath}  (the server now sends all of it)', () => poll.handler(drive, { name: 'operations/op-F', savePath }));
  check('the second read returns the receipt', same(retried.result, { name: 'operations/op-F', done: true, file: { path: savePath, mimeType: 'application/octet-stream', size: blob.length } }));
  check('the result of the second read parses against the output schema', pollSchema.output.safeParse(retried.result).success);
  check('the file now holds the served bytes, and nothing else is in the directory', sha(await readFile(savePath)) === sha(blob) && same(await listing(dir), ['kept.bin']));

  const dir2 = await caseDir();
  const savePath2 = path.join(dir2, 'never.bin');
  operations.set('operations/op-F2', [{ name: 'operations/op-F2', ...done('https://www.googleapis.com/download/dead') }]);
  content.set('www.googleapis.com/download/dead', (req) => req.socket.destroy());
  const dead = await run('get_operation {name: operations/op-F2, savePath}  (the server drops the connection before answering)', () => poll.handler(drive, { name: 'operations/op-F2', savePath: savePath2 }));
  check('a connection dropped before any answer throws, naming the operation', dead.error?.message.startsWith('Operation operations/op-F2 is done, but its content was not saved; get_operation with that name tries again. '));
  check('nothing was written', same(await listing(dir2), []));
}

// ===== 7
say('', `## 7. Content over the 25 MiB inline cap (${CAP} bytes) is saved whole`);
{
  const dir = await caseDir();
  const savePath = path.join(dir, 'big.bin');
  operations.set('start:FILE-G', [{ name: 'operations/op-G', ...done('https://www.googleapis.com/download/big') }]);
  content.set('www.googleapis.com/download/big', (_req, res, entry) => {
    entry.status = 200;
    res.writeHead(200, { 'content-type': 'video/mp4' }); // no Content-Length: chunked
    pump(res, entry, bigSize, bigChunk);
  });
  const { result } = await run(`download_file {fileId: FILE-G, savePath}  (${bigSize} bytes, sent chunked with no Content-Length)`, () => download.handler(drive, { fileId: 'FILE-G', savePath }));
  check(`the receipt's size is ${bigSize}, over the cap`, result?.file?.size === bigSize && bigSize > CAP, `${result?.file?.size}`);
  check('the result parses against the output schema', downloadSchema.output.safeParse(result).success);
  const savedHash = createHash('sha256');
  savedHash.update(await readFile(savePath));
  check('the saved bytes are the served bytes (sha256)', savedHash.digest('hex') === bigSha, bigSha.slice(0, 16));

  const savePath2 = path.join(dir, 'huge.bin');
  operations.set('start:FILE-G2', [{ name: 'operations/op-G2', ...done('https://www.googleapis.com/download/huge') }]);
  content.set('www.googleapis.com/download/huge', (_req, res, entry) => {
    entry.status = 200;
    res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': hugeSize });
    pump(res, entry, hugeSize, bigChunk);
  });
  globalThis.gc?.();
  const before = process.memoryUsage();
  let peak = before.rss;
  const sampler = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage().rss);
  }, 5);
  const huge = await run(`download_file {fileId: FILE-G2, savePath}  (${hugeSize} bytes)`, () => download.handler(drive, { fileId: 'FILE-G2', savePath: savePath2 }));
  clearInterval(sampler);
  check(`a ${hugeSize / MIB} MiB download is saved whole`, huge.result?.file?.size === hugeSize, `${huge.result?.file?.size}`);
  say(`  observed: resident memory rose by at most ${((peak - before.rss) / MIB).toFixed(1)} MiB (sampled every 5 ms) while ${hugeSize / MIB} MiB passed through this one process, which is also the server sending them`);
  check('resident memory rose by less than a quarter of the content: the content is streamed, not held', peak - before.rss < hugeSize / 4, `${((peak - before.rss) / MIB).toFixed(1)} MiB`);
  await rm(savePath2);
}

// ===== 8
say('', '## 8. A download URI that is not HTTPS at google.com or googleapis.com is refused before any request');
{
  const dir = await caseDir();
  const savePath = path.join(dir, 'kept.txt');
  await writeFile(savePath, 'what the path held before');
  const refusedUris = [
    ['another host', 'https://evil.example/steal'],
    ['plain http at a Google host', 'http://www.googleapis.com/download/x'],
    ['a Google name as a prefix of another domain', 'https://www.googleapis.com.evil.example/x'],
    ['a domain that only ends in the letters', 'https://evilgoogle.com/x'],
    ['googleusercontent.com', 'https://doc-0c-9s-docs.googleusercontent.com/x'],
    ['another scheme', 'ftp://www.googleapis.com/x'],
    ['an empty string', ''],
    ['text that is not a URL', 'not a url'],
    ['a number', 42],
  ];
  let index = 0;
  for (const [label, uri] of refusedUris) {
    index += 1;
    const name = `operations/op-H${index}`;
    operations.set(name, [{ name, ...done(uri) }]);
    const { error, requests, dialed: dials } = await run(`get_operation {name: ${name}}  (downloadUri: ${JSON.stringify(uri)})`, () => poll.handler(drive, { name, savePath }));
    check(`${label}: refused with "Drive reported no usable download URI."`, error?.message === `Operation ${name} is done, but its content was not saved; get_operation with that name tries again. Drive reported no usable download URI.`);
    check(`${label}: the only request and the only connection are the operations.get to www.googleapis.com`, requests.length === 1 && dials.every((d) => d === 'www.googleapis.com:443'), dials.join(', '));
  }
  operations.set('operations/op-H0', [{ name: 'operations/op-H0', done: true }]);
  const none = await run('get_operation {name: operations/op-H0}  (done, with neither error nor response)', () => poll.handler(drive, { name: 'operations/op-H0', savePath }));
  check('a done operation with no response is refused the same way', none.error?.message.endsWith('Drive reported no usable download URI.') && none.requests.length === 1);
  check('the file at savePath is as it was after every refusal', (await readFile(savePath, 'utf8')) === 'what the path held before' && same(await listing(dir), ['kept.txt']));
}

// ===== 9
say('', '## 9. Observations: what the host check accepts, and what happens when the content answer redirects');
say('  These record what this head does. The handler checks the first address only; node-fetch follows redirects.');
{
  const dir = await caseDir();
  const observe = async (label, uri, routes) => {
    const name = `operations/op-J${caseNumber}-${label.replace(/\W+/g, '-')}`;
    operations.set(name, [{ name, ...done(uri) }]);
    for (const [where, answer] of routes) content.set(where, answer);
    const savePath = path.join(dir, `${label.replace(/\W+/g, '-')}.bin`);
    const out = await run(`get_operation  (downloadUri: ${uri}; ${label})`, () => poll.handler(drive, { name, savePath }));
    say(`    connections dialed: ${out.dialed.join(', ')}`);
    return out;
  };
  const a = await observe('redirect from docs.google.com to googleusercontent.com', 'https://docs.google.com/export-a', [
    ['docs.google.com/export-a', redirect('https://doc-0c-9s-docs.googleusercontent.com/content-a')],
    ['doc-0c-9s-docs.googleusercontent.com/content-a', body(csv, 'text/csv')],
  ]);
  const aHop = a.requests.find((r) => r.host === 'doc-0c-9s-docs.googleusercontent.com');
  check('the redirect to googleusercontent.com is followed and the content saved', a.result?.file?.size === csv.length);
  check('the account token is sent to docs.google.com and NOT to googleusercontent.com', a.requests.find((r) => r.host === 'docs.google.com')?.authorization === 'Bearer probe-access' && aHop?.authorization === null, `second hop authorization: ${aHop?.authorization ?? 'none'}`);

  const b = await observe('redirect from www.googleapis.com to a host outside Google', 'https://www.googleapis.com/export-b', [
    ['www.googleapis.com/export-b', redirect('https://evil.example/content-b')],
    ['evil.example/content-b', body(csv, 'text/csv')],
  ]);
  const bHop = b.requests.find((r) => r.host === 'evil.example');
  check('the account token is NOT sent to a host outside Google reached by redirect', bHop === undefined || bHop.authorization === null, bHop ? `the redirect was followed; authorization there: ${bHop.authorization ?? 'none'}` : 'the redirect was not followed');
  say(`    observed: a redirect to a host outside Google ${bHop ? 'IS followed (without the token), and what that host sends is saved' : 'is not followed'}: ${b.error ? `threw ${b.error.message}` : JSON.stringify(b.result)}`);

  const c = await observe('redirect from docs.google.com to a host under it', 'https://docs.google.com/export-c', [
    ['docs.google.com/export-c', redirect('https://sub.docs.google.com/content-c')],
    ['sub.docs.google.com/content-c', body(csv, 'text/csv')],
  ]);
  say(`    observed: on a redirect to a host under the first one, authorization at the second hop is ${c.requests.find((r) => r.host === 'sub.docs.google.com')?.authorization ?? 'none'}`);

  const d = await observe('redirect from docs.google.com to another googleapis.com host', 'https://docs.google.com/export-d', [
    ['docs.google.com/export-d', redirect('https://storage.googleapis.com/content-d')],
    ['storage.googleapis.com/content-d', body(csv, 'text/csv')],
  ]);
  say(`    observed: on a redirect from google.com to googleapis.com, authorization at the second hop is ${d.requests.find((r) => r.host === 'storage.googleapis.com')?.authorization ?? 'none'}`);

  const e = await observe('a port in the URI', 'https://www.googleapis.com:8443/content-e', [['www.googleapis.com:8443/content-e', body(csv, 'text/csv')]]);
  say(`    observed: a URI naming a port passes the host check; the request ${e.requests.some((r) => r.kind === 'content') ? `is made to that port with authorization ${e.requests.find((r) => r.kind === 'content')?.authorization ?? 'none'}` : 'is not made'}: ${e.error ? `threw ${e.error.message}` : JSON.stringify(e.result)}`);

  const f = await observe('userinfo in the URI', 'https://user:secret@www.googleapis.com/content-f', [['www.googleapis.com/content-f', body(csv, 'text/csv')]]);
  say(`    observed: a URI with userinfo passes the host check; ${f.requests.some((r) => r.kind === 'content') ? `the request is made with authorization ${f.requests.find((r) => r.kind === 'content')?.authorization ?? 'none'}` : 'no content request is made'}: ${f.error ? `threw ${f.error.message}` : JSON.stringify(f.result)}`);
}

// ===== 10
say('', '## 10. A refused savePath makes no request at all');
{
  const dir = await caseDir();
  operations.set('start:FILE-K', [{ name: 'operations/op-K', ...done('https://www.googleapis.com/download/drive/v3/files/FILE-A') }]);
  operations.set('operations/op-K', [{ name: 'operations/op-K', ...done('https://www.googleapis.com/download/drive/v3/files/FILE-A') }]);
  const config = process.env.GOOGLE_MCP_DIR;
  const refusals = [
    ["a path inside the suite's config directory", path.join(config, 'tokens', 'agents.json'), /may not reach the suite's credentials/],
    ['a directory', dir, /it is a directory, and savePath must name a file/],
  ];
  for (const [label, savePath, expected] of refusals) {
    const started = await run(`download_file {fileId: FILE-K, savePath: ${savePath}}`, () => download.handler(drive, { fileId: 'FILE-K', savePath }));
    check(`download_file, ${label}: refused, and no request was made`, expected.test(started.error?.message ?? '') && started.requests.length === 0 && started.dialed.length === 0);
    const read = await run(`get_operation {name: operations/op-K, savePath: ${savePath}}`, () => poll.handler(drive, { name: 'operations/op-K', savePath }));
    check(`get_operation, ${label}: refused, and no request was made`, expected.test(read.error?.message ?? '') && read.requests.length === 0 && read.dialed.length === 0);
  }
  process.env.GOOGLE_MCP_FILES_DIR = dir;
  const outside = path.join(workdir, 'outside.bin');
  const escaped = await run(`download_file {fileId: FILE-K, savePath: ${outside}}  (GOOGLE_MCP_FILES_DIR=${dir})`, () => download.handler(drive, { fileId: 'FILE-K', savePath: outside }));
  check('with GOOGLE_MCP_FILES_DIR set, a path outside it is refused, and no request was made', /outside GOOGLE_MCP_FILES_DIR/.test(escaped.error?.message ?? '') && escaped.requests.length === 0);
  const escapedRead = await run(`get_operation {name: operations/op-K, savePath: ${dir}/../outside.bin}`, () => poll.handler(drive, { name: 'operations/op-K', savePath: `${dir}/../outside.bin` }));
  check('a ".." escape is refused the same way by get_operation', /outside GOOGLE_MCP_FILES_DIR/.test(escapedRead.error?.message ?? '') && escapedRead.requests.length === 0);
  const inside = await run(`download_file {fileId: FILE-K, savePath: ${dir}/inside.bin}`, () => download.handler(drive, { fileId: 'FILE-K', savePath: path.join(dir, 'inside.bin') }));
  check('a path inside it is written', inside.result?.file?.size === blob.length && same(await listing(dir), ['inside.bin']));
  delete process.env.GOOGLE_MCP_FILES_DIR;
  check('nothing was written outside the directory or in the config directory', !(await listing(workdir)).includes('outside.bin') && same(await listing(config), []));
}

say('', '## Every host the client dialed in this run (each connection was made to 127.0.0.1)');
const counts = new Map();
for (const d of dialed) counts.set(d, (counts.get(d) ?? 0) + 1);
for (const [host, count] of [...counts].sort()) say(`  ${host}  ${count}`);
check('every connection the client asked for was served by this script', dialed.length > 0 && served.length >= dialed.length - 1, `${dialed.length} connections, ${served.length} requests served`);

server.close();
server.closeAllConnections();
await rm(workdir, { recursive: true, force: true });
say('', `## ${failures.length === 0 ? `verdict PASS: ${passed} checks` : `verdict FAIL: ${failures.length} of ${passed + failures.length} checks failed`}`);
for (const failure of failures) say(`  failed: ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
