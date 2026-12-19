// What a caller of download_file and get_operation is told when the request for a finished
// download's content fails in the transport: before any answer, or partway through the body.
// The claim under test: the tool error names the operation, says how to try again, leaves the
// destination as it was, and names neither the download URI nor any part of it.
//
// Part 1 calls the BUILT operations (dist/, the published artifact) through the suite's own
// callOperation, the function that renders the MCP tool result, with a real google-auth-library
// OAuth2Client (gaxios and node-fetch, no fetchImplementation), so the errors are the ones the
// production transport raises. Each case is also run through the bare handler, to read the
// transport's own message off the thrown error's `cause` chain: that is what must not be shown.
// Part 2 starts the built stdio server (dist/drive/index.js) and makes the same calls over MCP,
// capturing the JSON-RPC answers and everything the server writes to stderr.
//
// Nothing in this script reaches Google. Every TLS connection either process asks for, whatever
// host and port the request names, is made to a server on 127.0.0.1 that this script starts
// (certificate made here), except where a case routes one host to a closed local port or to a
// name under .invalid, to raise ECONNREFUSED and ENOTFOUND. The credentials are made up.
//
// Usage: node content-failure-probe.mjs <checkout with dist built> <port> <empty workdir>
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, portArg, workdir] = process.argv.slice(2);
const port = Number(portArg);
await rm(workdir, { recursive: true, force: true });
await mkdir(path.join(workdir, 'config', 'tokens'), { recursive: true });
await mkdir(path.join(workdir, 'files'), { recursive: true });
process.env.GOOGLE_MCP_DIR = path.join(workdir, 'config');
for (const name of ['GOOGLE_MCP_FILES_DIR', 'GOOGLE_MCP_CLIENT_SECRET', 'GOOGLE_MCP_TOKEN', 'HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) delete process.env[name];

const at = (p) => pathToFileURL(path.join(root, p)).href;
const { service } = await import(at('dist/drive/service.js'));
const { callOperation } = await import(at('dist/lib/server.js'));
const download = await import(at('dist/drive/methods/download_file/handler.js'));
const poll = await import(at('dist/drive/methods/get_operation/handler.js'));
const { OAuth2Client } = await import(at('node_modules/google-auth-library/build/src/index.js'));
const { drive: driveClient } = await import(at('node_modules/@googleapis/drive/build/index.js'));
const sdk = path.join(root, 'node_modules/@modelcontextprotocol/sdk/dist/esm');
const { Client } = await import(path.join(sdk, 'client/index.js'));
const { StdioClientTransport } = await import(path.join(sdk, 'client/stdio.js'));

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
const listing = async (dir) => (await readdir(dir)).sort();
const EARLIER = 'what the path held before';

// ---- hosts. The certificate covers every name but UNCOVERED, whose TLS handshake therefore fails.
const REFUSED = 'docs.usercontent.google.com'; // routed to a closed local port
const UNRESOLVED = 'storage.googleapis.com'; // routed to a name under .invalid
const UNCOVERED = 'drive.usercontent.google.com'; // served, but not named by the certificate
const HOP = 'doc-0c-9s-docs.googleusercontent.com'; // where a docs.google.com answer redirects
const names = ['www.googleapis.com', 'oauth2.googleapis.com', 'docs.google.com', REFUSED, UNRESOLVED, HOP];
execFileSync('openssl', [
  'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=issue-424-probe',
  '-keyout', path.join(workdir, 'key.pem'), '-out', path.join(workdir, 'cert.pem'),
  '-addext', `subjectAltName=${names.map((n) => `DNS:${n}`).join(',')}`,
], { stdio: 'ignore' });
const key = await readFile(path.join(workdir, 'key.pem'));
const cert = await readFile(path.join(workdir, 'cert.pem'));

// A local port nothing listens on, for ECONNREFUSED.
let closedPort = 0;
for (let candidate = port + 1; candidate < port + 20 && closedPort === 0; candidate += 1) {
  const refused = await new Promise((resolve) => {
    const socket = net.connect(candidate, '127.0.0.1');
    socket.once('connect', () => (socket.destroy(), resolve(false)));
    socket.once('error', (error) => resolve(error.code === 'ECONNREFUSED'));
  });
  if (refused) closedPort = candidate;
}

// ---- content
const MIB = 1024 * 1024;
const blob = randomBytes(300_000);
const bigChunk = randomBytes(256 * 1024);
const bigSize = 64 * MIB;

// ---- the local stand-in for every Google host
const served = [];
const operations = new Map();
const content = new Map();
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
    const answer = operations.get(`start:${decodeURIComponent(url.pathname.split('/')[4])}`);
    return answer ? json(200, answer) : json(404, { error: { code: 404, message: 'File not found.' } });
  }
  if (host === 'www.googleapis.com' && req.method === 'GET' && url.pathname.startsWith('/drive/v3/operations/')) {
    const answer = operations.get(decodeURIComponent(url.pathname.slice('/drive/v3/operations/'.length)));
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
const whole = (bytes) => (_req, res, entry) => {
  entry.status = 200;
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': bytes.length });
  entry.sent = bytes.length;
  res.end(bytes);
};
const dropBeforeAnswer = (req, _res, entry) => {
  entry.status = 'dropped before any answer';
  req.socket.destroy();
};
/** 200, a third of the body, then the connection is destroyed. `declared` false sends it chunked. */
const dropMidBody = (declared) => (_req, res, entry) => {
  entry.status = 200;
  res.writeHead(200, { 'content-type': 'application/octet-stream', ...(declared ? { 'content-length': blob.length } : {}) });
  res.write(blob.subarray(0, 100_000), () => {
    entry.sent = 100_000;
    res.destroy();
  });
};
const redirectTo = (location) => (_req, res, entry) => {
  entry.status = 302;
  res.writeHead(302, { location });
  res.end();
};
const endless = (_req, res, entry) => {
  entry.status = 200;
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': bigSize });
  const write = () => {
    while (entry.sent < bigSize && !res.destroyed) {
      entry.sent += bigChunk.length;
      if (!res.write(bigChunk)) return res.once('drain', write);
    }
    if (!res.destroyed) res.end();
  };
  write();
};
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

/** Where a connection for `host` is really made. The same table drives the stdio server's preload. */
const route = (host) => {
  if (host === REFUSED) return { host: '127.0.0.1', port: closedPort };
  if (host === UNRESOLVED) return { host: 'issue-424-probe.invalid', port };
  return { host: '127.0.0.1', port };
};
const dialed = [];
class LocalAgent extends https.Agent {
  createConnection(options, callback) {
    dialed.push(`${options.host}:${options.port}`);
    return super.createConnection({ ...options, ...route(options.host), ca: cert, servername: options.servername || options.host }, callback);
  }
}
const auth = new OAuth2Client({ clientId: 'probe-client', clientSecret: 'probe-secret', transporterOptions: { agent: new LocalAgent() } });
auth.setCredentials({ access_token: 'probe-access', refresh_token: 'probe-refresh', expiry_date: Date.now() + 3_600_000 });
const drive = driveClient({ version: 'v3', auth });

const files = path.join(workdir, 'files');
let caseNumber = 0;
async function caseDir() {
  caseNumber += 1;
  const dir = path.join(files, `case-${String(caseNumber).padStart(2, '0')}`);
  await mkdir(dir, { recursive: true });
  return dir;
}
const done = (uri) => ({ done: true, metadata: { '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileMetadata' }, response: { '@type': 'type.googleapis.com/google.apps.drive.v3.DownloadFileResponse', downloadUri: uri, partialDownloadAllowed: true } });

/** Every message and code on an error's `cause` chain, outermost first. */
function chain(error) {
  const links = [];
  for (let at = error, depth = 0; at !== undefined && at !== null && depth < 8; at = at.cause, depth += 1) {
    links.push({ message: at instanceof Error ? at.message : String(at), code: at?.code });
  }
  return links;
}

// The parts of a download URI and of the request that a caller must never be shown.
const MARKER = 'PRIVATE_TEST';
const QUERY = `?id=SECRET-FILE&resourcekey=SECRET-KEY&marker=${MARKER}`;
const forbidden = (extra = []) => ['https://', '://', 'googleapis.com', 'google.com', 'googleusercontent.com', '/download/', 'SECRET-FILE', 'SECRET-KEY', 'resourcekey', 'marker', MARKER, 'probe-access', 'probe-refresh', '127.0.0.1', '.invalid', ...extra];
const found = (text, parts) => parts.filter((part) => text.includes(part));

// callOperation renders a thrown error as `Error: <message>`.
const PRE_ANSWER = /^Error: Operation (\S+) is done, but its content was not saved; get_operation with that name tries again\. The request for the content failed before Drive answered(?: \((\w{1,40})\))?\.$/;
const MID_BODY = (savePath) => new RegExp(`^Error: Operation (\\S+) is done, but its content was not saved; get_operation with that name tries again\\. Saving to ${savePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} failed, and that path is as it was: the transfer from Drive stopped before the content ended(?: \\((\\w{1,40})\\))?$`);

/**
 * One failing download, through both methods. For each: the bare handler (to read the cause
 * chain), then callOperation (the tool result a caller gets), then the checks.
 */
async function failing(label, uriOf, routes, wording, expectCode) {
  say('', `### ${label}`);
  for (const method of ['download_file', 'get_operation']) {
    const dir = await caseDir();
    const savePath = path.join(dir, 'kept.bin');
    await writeFile(savePath, EARLIER);
    const id = `${method === 'download_file' ? 'D' : 'G'}${caseNumber}`;
    const name = `operations/op-${id}`;
    const uri = uriOf(id);
    operations.set(`start:FILE-${id}`, { name, ...done(uri) });
    operations.set(name, { name, ...done(uri) });
    for (const [where, answer] of routes(id)) content.set(where, answer);
    const args = method === 'download_file' ? { fileId: `FILE-${id}`, savePath } : { name, savePath };
    const handler = method === 'download_file' ? download.handler : poll.handler;

    const thrown = await handler(drive, args).then(() => undefined, (error) => error);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const from = served.length;
    const result = await callOperation(service.operations, drive, method, args);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const requests = served.slice(from);
    const text = result.content?.[0]?.text ?? '';
    const links = chain(thrown);
    const transport = links.filter((link) => link.message.includes(MARKER) || /https?:\/\//.test(link.message));

    say(`> ${method} ${JSON.stringify(args)}   (downloadUri: ${uri})`);
    for (const r of requests) say(`    ${r.method} https://${r.host}${r.path}${r.query}  -> ${r.status ?? 'no answer'}${r.kind === 'content' ? `, ${r.sent} bytes sent` : ''}`);
    say(`  the transport's own account, from the thrown error's cause chain (never part of a result):`);
    for (const [depth, link] of links.entries()) if (depth > 0) say(`    cause ${depth}: ${link.code === undefined ? '' : `[code ${JSON.stringify(link.code)}] `}${link.message}`);
    say(`< tool result: ${JSON.stringify(result)}`);

    const pattern = wording === 'pre-answer' ? PRE_ANSWER : MID_BODY(savePath);
    const match = pattern.exec(text);
    check(`${method}: the result is an MCP tool error with one text item and no structured content`, result.isError === true && Array.isArray(result.content) && result.content.length === 1 && result.content[0].type === 'text' && result.structuredContent === undefined);
    check(`${method}: its text is the fixed wording, names the operation, and says get_operation tries again`, match !== null && match[1] === name, text);
    check(`${method}: the only word of the transport's it carries is the error code ${expectCode}`, match !== null && (expectCode instanceof RegExp ? expectCode.test(match[2] ?? '') : match[2] === expectCode), `code shown: ${match?.[2] ?? 'none'}`);
    const leaked = found(JSON.stringify(result), forbidden());
    check(`${method}: the whole result names no scheme, host, path, query key, query value, or token`, leaked.length === 0, leaked.length ? `found: ${leaked.join(', ')}` : '');
    check(`${method}: the tool result's text is "Error: " and the message the handler throws, nothing more`, thrown instanceof Error && text === `Error: ${thrown.message}`);
    say(`  observed: ${transport.length > 0 ? `the transport's own message does quote the address (${found(transport.map((l) => l.message).join(' '), forbidden()).join(', ')}), so this case is one that would show it` : "the transport's own message does not quote the address in this case"}`);
    check(`${method}: the file at savePath is as it was, and nothing else is in the directory`, (await readFile(savePath, 'utf8')) === EARLIER && same(await listing(dir), ['kept.bin']), (await listing(dir)).join(', '));
  }
}

say(`# Tool errors of download_file and get_operation when the transport fails, ${new Date().toISOString()}`);
say(`code under test: ${execFileSync('git', ['-C', root, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it)`);
say(`node ${process.version}; gaxios ${JSON.parse(await readFile(path.join(root, 'node_modules/gaxios/package.json'))).version}; node-fetch ${JSON.parse(await readFile(path.join(root, 'node_modules/node-fetch/package.json'))).version}; google-auth-library ${JSON.parse(await readFile(path.join(root, 'node_modules/google-auth-library/package.json'))).version}`);
say(`TLS stand-in on 127.0.0.1:${port}; closed port ${closedPort}; the access token is the made-up string "probe-access"; every download URI carries the query ${QUERY}`);
check('a closed local port was found for the refused-connection case', closedPort !== 0);

say('', '## Part 1. The built operations through callOperation, with the production OAuth2Client transport');

say('', '## 1. The request for the content fails before any answer');
await failing('1a. The connection is dropped before any answer', (id) => `https://www.googleapis.com/download/drive/v3/files/x-${id}${QUERY}`, (id) => [[`www.googleapis.com/download/drive/v3/files/x-${id}`, dropBeforeAnswer]], 'pre-answer', 'ECONNRESET');
await failing('1b. The connection is refused', (id) => `https://${REFUSED}/download/x-${id}${QUERY}`, () => [], 'pre-answer', 'ECONNREFUSED');
await failing('1c. The host name does not resolve', (id) => `https://${UNRESOLVED}/download/x-${id}${QUERY}`, () => [], 'pre-answer', 'ENOTFOUND');
await failing('1d. The TLS handshake fails (the certificate does not name the host)', (id) => `https://${UNCOVERED}/download/x-${id}${QUERY}`, () => [], 'pre-answer', /^ERR_TLS_\w+$/);
await failing('1e. The answer redirects, and the connection to the second address is dropped', (id) => `https://docs.google.com/download/export-${id}${QUERY}`, (id) => [
  [`docs.google.com/download/export-${id}`, redirectTo(`https://${HOP}/download/hop-${id}?token=SECRET-KEY&marker=${MARKER}`)],
  [`${HOP}/download/hop-${id}`, dropBeforeAnswer],
], 'pre-answer', 'ECONNRESET');

say('', '## 2. The transfer stops partway through the body');
await failing('2a. 100000 of a declared 300000 bytes, then the connection is destroyed', (id) => `https://www.googleapis.com/download/drive/v3/files/y-${id}${QUERY}`, (id) => [[`www.googleapis.com/download/drive/v3/files/y-${id}`, dropMidBody(true)]], 'mid-body', /^\w+$/);
await failing('2b. The same, sent chunked with no Content-Length', (id) => `https://www.googleapis.com/download/drive/v3/files/z-${id}${QUERY}`, (id) => [[`www.googleapis.com/download/drive/v3/files/z-${id}`, dropMidBody(false)]], 'mid-body', /^\w+$/);
await failing('2c. After a redirect, the body from the second address stops partway', (id) => `https://docs.google.com/download/export2-${id}${QUERY}`, (id) => [
  [`docs.google.com/download/export2-${id}`, redirectTo(`https://${HOP}/download/hop2-${id}?token=SECRET-KEY&marker=${MARKER}`)],
  [`${HOP}/download/hop2-${id}`, dropMidBody(true)],
], 'mid-body', /^\w+$/);

say('', '## 3. The name in the error is enough to try again: a failed start, then get_operation with the name read from the error text');
{
  const dir = await caseDir();
  const savePath = path.join(dir, 'kept.bin');
  await writeFile(savePath, EARLIER);
  const name = 'operations/op-RETRY';
  const uri = `https://www.googleapis.com/download/drive/v3/files/retry${QUERY}`;
  operations.set('start:FILE-RETRY', { name, ...done(uri) });
  operations.set(name, { name, ...done(uri) });
  content.set('www.googleapis.com/download/drive/v3/files/retry', dropMidBody(true));
  const first = await callOperation(service.operations, drive, 'download_file', { fileId: 'FILE-RETRY', savePath });
  say(`> download_file {fileId: FILE-RETRY, savePath}  (the transfer stops partway)`, `< tool result: ${JSON.stringify(first)}`);
  const named = /^Error: Operation (\S+) is done/.exec(first.content?.[0]?.text ?? '')?.[1];
  check('the failed start is a tool error whose text gives the operation name', first.isError === true && named === name, named);
  check('savePath is as it was', (await readFile(savePath, 'utf8')) === EARLIER);
  content.set('www.googleapis.com/download/drive/v3/files/retry', whole(blob));
  const second = await callOperation(service.operations, drive, 'get_operation', { name: named ?? '', savePath });
  say(`> get_operation {name: ${named}, savePath}  (the content is now served whole)`, `< tool result: ${JSON.stringify(second)}`);
  check('get_operation with that name returns the receipt', second.isError !== true && same(second.structuredContent, { name, done: true, file: { path: savePath, mimeType: 'application/octet-stream', size: blob.length } }));
  check('the file now holds the served bytes (sha256), and nothing else is in the directory', sha(await readFile(savePath)) === sha(blob) && same(await listing(dir), ['kept.bin']), sha(blob).slice(0, 16));
}

say('', '## 4. A failure of the local write is still reported in its own words, and the connection is closed');
{
  const dir = await caseDir();
  const locked = path.join(dir, 'read-only');
  await mkdir(locked);
  await chmod(locked, 0o555);
  const savePath = path.join(locked, 'never.bin');
  const name = 'operations/op-WRITE';
  operations.set(name, { name, ...done(`https://www.googleapis.com/download/drive/v3/files/write${QUERY}`) });
  content.set('www.googleapis.com/download/drive/v3/files/write', endless);
  const from = served.length;
  const result = await callOperation(service.operations, drive, 'get_operation', { name, savePath });
  await new Promise((resolve) => setTimeout(resolve, 300));
  const request = served.slice(from).find((r) => r.kind === 'content');
  const text = result.content?.[0]?.text ?? '';
  say(`> get_operation {name: ${name}, savePath: <a file in a directory this user cannot write to>}  (${bigSize} bytes on offer)`, `< tool result: ${JSON.stringify(result)}`);
  check('the error names the operation and reports the write failure in the file system\'s words (EACCES)', result.isError === true && text.startsWith(`Error: Operation ${name} is done, but its content was not saved; get_operation with that name tries again. Saving to ${savePath} failed, and that path is as it was: EACCES`));
  check('it is not reported as a failed transfer', !text.includes('the transfer from Drive stopped'));
  const leaked = found(JSON.stringify(result), forbidden());
  check('the result names no part of the download URI', leaked.length === 0, leaked.join(', '));
  check('the connection for the content was closed, with most of the content unsent', request?.closed === true && request.sent < bigSize / 2, `${request?.sent} of ${bigSize} bytes left the server; closed ${request?.closed}`);
  await chmod(locked, 0o755);
  check('nothing was written', same(await listing(locked), []));
}

// ================= Part 2: the built stdio server, over MCP
say('', '## Part 2. The built stdio server (dist/drive/index.js) over MCP: the JSON-RPC answer and stderr');
{
  const config = path.join(workdir, 'config');
  await writeFile(path.join(config, 'client_secret.json'), JSON.stringify({ installed: { client_id: 'probe-client', client_secret: 'probe-secret', redirect_uris: ['http://localhost'] } }));
  await writeFile(path.join(config, 'tokens', 'probe.json'), JSON.stringify({ access_token: 'probe-access', refresh_token: 'probe-refresh', expiry_date: Date.now() + 3_600_000, token_type: 'Bearer', scope: 'https://www.googleapis.com/auth/drive' }));
  // Loaded into the server process before its own code: every TLS connection it asks for is made
  // where `route` says, as the agent above does for Part 1. The server's code is untouched.
  const preload = path.join(workdir, 'route-to-stand-in.cjs');
  await writeFile(preload, `
const https = require('node:https');
const fs = require('node:fs');
const ca = fs.readFileSync(${JSON.stringify(path.join(workdir, 'cert.pem'))});
const route = (host) => host === ${JSON.stringify(REFUSED)} ? { host: '127.0.0.1', port: ${closedPort} } : host === ${JSON.stringify(UNRESOLVED)} ? { host: 'issue-424-probe.invalid', port: ${port} } : { host: '127.0.0.1', port: ${port} };
const createConnection = https.Agent.prototype.createConnection;
process.stderr.write('issue-424 probe preload: TLS connections are routed to the stand-in\\n');
https.Agent.prototype.createConnection = function (options, callback) {
  return createConnection.call(this, { ...options, ...route(options.host), ca, servername: options.servername || options.host }, callback);
};
`);
  const transport = new StdioClientTransport({
    command: 'node',
    args: ['--require', preload, path.join(root, 'dist/drive/index.js')],
    env: { PATH: process.env.PATH, HOME: path.join(workdir, 'home'), GOOGLE_MCP_DIR: config, GOOGLE_MCP_ACCOUNT: 'probe' },
    stderr: 'pipe',
  });
  let stderr = '';
  transport.stderr?.on('data', (data) => {
    stderr += data;
  });
  const client = new Client({ name: 'issue-424-content-failure-probe', version: '0' });
  await client.connect(transport);
  const overWire = async (label, tool, args) => {
    const from = served.length;
    const result = await client.callTool({ name: tool, arguments: args });
    await new Promise((resolve) => setTimeout(resolve, 50));
    say(`> tools/call ${tool} ${JSON.stringify(args)}   (${label})`);
    for (const r of served.slice(from)) say(`    ${r.method} https://${r.host}${r.path}${r.query}  authorization: ${r.authorization ?? 'none'}  -> ${r.status ?? 'no answer'}${r.kind === 'content' ? `, ${r.sent} bytes sent` : ''}`);
    say(`< ${JSON.stringify(result)}`);
    return { result, requests: served.slice(from) };
  };
  const wireCases = [
    ['the connection is dropped before any answer', 'W1', (id) => `https://www.googleapis.com/download/drive/v3/files/w-${id}${QUERY}`, (id) => [[`www.googleapis.com/download/drive/v3/files/w-${id}`, dropBeforeAnswer]], 'pre-answer'],
    ['the connection is refused', 'W2', (id) => `https://${REFUSED}/download/w-${id}${QUERY}`, () => [], 'pre-answer'],
    ['the transfer stops partway', 'W3', (id) => `https://www.googleapis.com/download/drive/v3/files/w-${id}${QUERY}`, (id) => [[`www.googleapis.com/download/drive/v3/files/w-${id}`, dropMidBody(true)]], 'mid-body'],
  ];
  for (const [label, tag, uriOf, routes, wording] of wireCases) {
    for (const method of ['download_file', 'get_operation']) {
      const dir = await caseDir();
      const savePath = path.join(dir, 'kept.bin');
      await writeFile(savePath, EARLIER);
      const id = `${tag}-${method === 'download_file' ? 'D' : 'G'}`;
      const name = `operations/op-${id}`;
      operations.set(`start:FILE-${id}`, { name, ...done(uriOf(id)) });
      operations.set(name, { name, ...done(uriOf(id)) });
      for (const [where, answer] of routes(id)) content.set(where, answer);
      const { result, requests } = await overWire(label, method, method === 'download_file' ? { fileId: `FILE-${id}`, savePath } : { name, savePath });
      const text = result.content?.[0]?.text ?? '';
      const match = (wording === 'pre-answer' ? PRE_ANSWER : MID_BODY(savePath)).exec(text);
      check(`${method}, ${label}: isError, with the fixed wording, the operation name, and a bare error code`, result.isError === true && match !== null && match[1] === name && /^\w+$/.test(match[2] ?? ''), `code shown: ${match?.[2] ?? 'none'}`);
      const leaked = found(JSON.stringify(result), forbidden());
      check(`${method}, ${label}: the JSON-RPC result names no part of the download URI and no token`, leaked.length === 0, leaked.join(', '));
      check(`${method}, ${label}: the server's request for the operation carried the account token, so the call ran as the account`, requests[0]?.authorization === 'Bearer probe-access');
      check(`${method}, ${label}: savePath is as it was, and nothing else is in the directory`, (await readFile(savePath, 'utf8')) === EARLIER && same(await listing(dir), ['kept.bin']));
    }
  }
  // The same server still saves a download once the content is served.
  {
    const dir = await caseDir();
    const savePath = path.join(dir, 'saved.bin');
    content.set('www.googleapis.com/download/drive/v3/files/w-W3-G', whole(blob));
    const { result } = await overWire('the content is now served whole', 'get_operation', { name: 'operations/op-W3-G', savePath });
    check('after the failures, get_operation with the same name saves the content over the same server', result.isError !== true && result.structuredContent?.file?.size === blob.length && sha(await readFile(savePath)) === sha(blob));
  }
  await client.close();
  await new Promise((resolve) => setTimeout(resolve, 100));
  say('', `everything the server wrote to stderr during those calls (${stderr.length} characters):`, stderr.length === 0 ? '  (nothing)' : stderr.replace(/^/gm, '  | '));
  check('stderr was being captured: the line the preload writes at startup is there', stderr.includes('issue-424 probe preload'));
  const logged = found(stderr, forbidden());
  check("the server's stderr names no part of a download URI and no token", logged.length === 0, logged.join(', '));
}

say('', '## Where the connections of Part 1 were asked to go (each was made to this machine, or to the closed port or the .invalid name)');
const counts = new Map();
for (const d of dialed) counts.set(d, (counts.get(d) ?? 0) + 1);
for (const [host, count] of [...counts].sort()) say(`  ${host}  ${count}`);

server.close();
server.closeAllConnections();
await rm(workdir, { recursive: true, force: true });
say('', `## ${failures.length === 0 ? `verdict PASS: ${passed} checks` : `verdict FAIL: ${failures.length} of ${passed + failures.length} checks failed`}`);
for (const failure of failures) say(`  failed: ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
