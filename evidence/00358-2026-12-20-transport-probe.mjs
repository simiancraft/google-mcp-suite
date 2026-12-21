// Transport probe for Chat's upload_media and download_media.
// Usage: node transport-probe.mjs <repo-root> [work-parent]   (after `bun run build`)
//
// An MCP client talks over an in-memory transport to the server built from the
// Chat service definition in dist/. The Google client is the real
// @googleapis/chat client, authorized the way src/auth/oauth.ts authorizes it:
// a google-auth-library OAuth2Client with no fetchImplementation, so requests
// travel through the library's default transport and response bodies have the
// type production sees. The OAuth2Client's transporter is wrapped once: a
// request addressed to https://chat.googleapis.com is re-addressed to an HTTP
// server on 127.0.0.1 that plays Chat, and a request addressed anywhere else
// is refused and counted. The access token is the literal string
// "probe-token"; no account or credential is involved and nothing reaches
// Google.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, constants, existsSync, openSync } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rm,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
const workParent = process.argv[3] ?? tmpdir();
const require = createRequire(join(root, 'package.json'));
const load = (spec) => import(pathToFileURL(require.resolve(spec)).href);
const dist = (file) => import(pathToFileURL(join(root, 'dist', file)).href);
const { Client } = await load('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await load('@modelcontextprotocol/sdk/inMemory.js');
const { chat } = await load('@googleapis/chat');
const { OAuth2Client } = await load('google-auth-library');
const { createServer } = await dist('lib/server.js');
const { service } = await dist('chat/service.js');

const MIB = 1024 * 1024;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const work = await mkdtemp(join(workParent, 'proof-358-'));
// Printed text never carries the machine's own directory names.
const clean = (text) => String(text).replaceAll(work, '<work>').replaceAll(root, '<repo>');
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(clean(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`));
};
const section = (title) => console.log(`\n=== ${title} ===`);
const show = (label, value) =>
  console.log(clean(`${label}: ${typeof value === 'string' ? value : JSON.stringify(value, null, 2)}`));

// An 'error' event nobody listens to, or a rejection nobody awaits, would end
// a server process. Both are counted here and must stay at zero.
const unheard = [];
process.on('uncaughtException', (error) => unheard.push(`uncaughtException: ${error?.message}`));
process.on('unhandledRejection', (error) => unheard.push(`unhandledRejection: ${error?.message}`));

// ---------------------------------------------------------------- fake Chat
const served = randomBytes(4096); // arbitrary binary, not valid UTF-8
const requests = [];
const streamed = {}; // route -> { offered, written, clientClosedEarly }

function streamBytes(res, route, total) {
  const state = { offered: total, written: 0, clientClosedEarly: false };
  streamed[route] = state;
  const chunk = Buffer.alloc(MIB, 0x61);
  res.writeHead(200, { 'content-type': 'application/octet-stream' });
  res.on('close', () => {
    if (state.written < total) state.clientClosedEarly = true;
  });
  const pump = () => {
    while (state.written < total) {
      if (res.destroyed) return;
      const piece = chunk.subarray(0, Math.min(MIB, total - state.written));
      state.written += piece.length;
      if (!res.write(piece)) return res.once('drain', pump);
    }
    res.end();
  };
  pump();
}

const googleError = (code, status, message) =>
  JSON.stringify({ error: { code, message, status } }, null, 2);

const fake = createHttpServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  requests.push({ method: req.method, url: req.url, headers: req.headers, body });
  const url = new URL(req.url, 'http://fake');
  if (req.method === 'POST' && url.pathname.startsWith('/upload/')) {
    if (url.pathname.includes('/spaces/DENIED/')) {
      res.writeHead(403, { 'content-type': 'application/json; charset=UTF-8' });
      return res.end(googleError(403, 'PERMISSION_DENIED', 'The caller does not have permission'));
    }
    if (url.pathname.includes('/spaces/BARE/')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end('{}');
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(
      JSON.stringify({
        attachmentDataRef: { resourceName: 'media-ref-1', attachmentUploadToken: 'upload-token-1' },
      }),
    );
  }
  const name = decodeURIComponent(url.pathname.replace('/v1/media/', ''));
  if (name === 'ok') {
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    return res.end(served);
  }
  if (name === 'empty') {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '0' });
    return res.end();
  }
  if (name === 'exact-inline') return streamBytes(res, name, 25 * MIB);
  if (name === 'over-inline') return streamBytes(res, name, 64 * MIB);
  if (name === 'exact-file') return streamBytes(res, name, 200 * MIB);
  if (name === 'over-file') return streamBytes(res, name, 264 * MIB);
  if (name === 'truncated') {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '100000' });
    res.write(Buffer.alloc(1000, 0x62));
    return setTimeout(() => res.destroy(), 50);
  }
  if (name.startsWith('cut-after-headers-')) {
    // Headers only, then the connection is dropped: the body fails before a
    // single byte of it arrives, `delay` milliseconds after the headers.
    const delay = Number(name.slice('cut-after-headers-'.length));
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '100000' });
    res.flushHeaders();
    return setTimeout(() => res.socket?.destroy(), delay);
  }
  if (name === 'denied') {
    res.writeHead(403, { 'content-type': 'application/json; charset=UTF-8' });
    return res.end(googleError(403, 'PERMISSION_DENIED', 'The caller does not have permission'));
  }
  res.writeHead(404, { 'content-type': 'application/json; charset=UTF-8' });
  return res.end(googleError(404, 'NOT_FOUND', 'Requested entity was not found.'));
});
let port = 44358;
for (;;) {
  try {
    await new Promise((resolve, reject) => {
      fake.once('error', reject);
      fake.listen(port, '127.0.0.1', () => {
        fake.off('error', reject);
        resolve();
      });
    });
    break;
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    port += 1;
  }
}

// The production client shape, with its transporter re-addressed to loopback.
const auth = new OAuth2Client('probe-client-id', 'probe-client-secret', 'http://localhost:3000');
auth.setCredentials({ access_token: 'probe-token', expiry_date: Date.now() + 3_600_000 });
const asked = [];
const refusedElsewhere = [];
const transporter = auth.transporter;
const send = transporter.request.bind(transporter);
transporter.request = (options) => {
  const original = new URL(String(options.url));
  // Query parameters travel separately at this layer (options.params), so the
  // address recorded here is the origin and path; the loopback server's
  // request line shows the query the transport then appended.
  asked.push(`${options.method ?? 'GET'} ${original.origin}${original.pathname}`);
  if (original.origin !== 'https://chat.googleapis.com') {
    refusedElsewhere.push(original.href);
    return Promise.reject(new Error(`probe refused a request to ${original.origin}`));
  }
  return send({ ...options, url: `http://127.0.0.1:${port}${original.pathname}${original.search}` });
};

// ------------------------------------------------- throwaway config and files
const configDir = join(work, 'config');
const files = join(work, 'files');
await mkdir(join(configDir, 'tokens'), { recursive: true });
await mkdir(files);
const tokenFile = join(configDir, 'tokens', 'probe.json');
await writeFile(tokenFile, '{"refresh_token":"fake-refresh"}');
for (const key of ['GOOGLE_MCP_TOKEN', 'GOOGLE_MCP_CLIENT_SECRET', 'GOOGLE_MCP_FILES_DIR'])
  delete process.env[key];
process.env.GOOGLE_MCP_DIR = configDir;
process.env.GOOGLE_MCP_ACCOUNT = 'probe';

const google = chat({ version: 'v1', auth });
const mcp = await createServer({ ...service, client: async () => google }, 'probe');
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await mcp.connect(serverSide);
const client = new Client({ name: 'transport-probe', version: '0' });
await client.connect(clientSide);

const call = async (name, args) => {
  const before = requests.length;
  const started = Date.now();
  const result = await client.callTool({ name, arguments: args });
  const text = result.content?.[0]?.text ?? '';
  return {
    isError: result.isError === true,
    text,
    value: result.isError ? undefined : (result.structuredContent ?? JSON.parse(text)),
    sent: requests.slice(before),
    ms: Date.now() - started,
  };
};
const exists = async (p) => {
  try {
    await lstat(p);
    return true;
  } catch {
    return false;
  }
};
// A file's text, or the error code when it cannot be read (it may be gone).
const textAt = async (p) => readFile(p, 'utf8').catch((error) => `<${error.code}>`);
const partFiles = async (dir) => (await readdir(dir)).filter((name) => name.endsWith('.part'));
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

section('environment');
show('node', process.version);
{
  const { data } = await google.media.download(
    { resourceName: 'ok', alt: 'media' },
    { responseType: 'stream' },
  );
  show('response body type the transport hands a handler', data.constructor.name);
  check('the body is a Node stream, as in production (not a web ReadableStream)',
    typeof data.destroy === 'function' && typeof data.pipe === 'function' && typeof data.getReader !== 'function');
  data.destroy();
  requests.length = 0;
}

// ------------------------------------------------------------------ tools/list
section('tools/list');
const { tools } = await client.listTools();
show('names', tools.map((tool) => tool.name));
const listed = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
for (const name of ['upload_media', 'download_media']) show(name, listed[name]);
show('instructions', client.getInstructions());
const hints = (t) => [t.annotations.readOnlyHint, t.annotations.destructiveHint, t.annotations.idempotentHint, t.annotations.openWorldHint];
check('upload_media hints: not read-only, not destructive, not idempotent, closed-world',
  JSON.stringify(hints(listed.upload_media)) === '[false,false,false,false]');
check('download_media hints: read-only, not destructive, idempotent, closed-world',
  JSON.stringify(hints(listed.download_media)) === '[true,false,true,false]');
check('no listed tool wraps spaces.messages.attachments.get',
  !tools.some((tool) => /attachments\/get/.test(tool._meta?.['com.simiancraft.google-mcp/source'] ?? '')));

// -------------------------------------------------------------------- upload
section('upload_media: base64Content');
const text = Buffer.from('hello attachment \u00e9\n');
let r = await call('upload_media', {
  parent: 'spaces/AAA',
  filename: 'hello.txt',
  mimeType: 'text/plain',
  base64Content: text.toString('base64'),
});
show('client asked for', asked.at(-1));
show('result', r.value ?? r.text);
let sent = r.sent[0];
show('request line', `${sent.method} ${sent.url}`);
show('content-type', sent.headers['content-type']);
show('authorization', sent.headers.authorization);
show('body', sent.body.toString('latin1'));
check('one request, POST to the upload path with uploadType=multipart',
  r.sent.length === 1 && sent.method === 'POST' &&
    sent.url === '/upload/v1/spaces/AAA/attachments:upload?uploadType=multipart');
check('client asked for chat.googleapis.com',
  asked.at(-1) === 'POST https://chat.googleapis.com/upload/v1/spaces/AAA/attachments:upload');
check('the request carries the OAuth2Client bearer', sent.headers.authorization === 'Bearer probe-token');
check('multipart/related body', /^multipart\/related; boundary=/.test(sent.headers['content-type']));
check('JSON part is exactly {"filename":"hello.txt"}', sent.body.includes('\r\n\r\n{"filename":"hello.txt"}\r\n'));
check('media part carries the supplied MIME type', /content-type: text\/plain\r\n/i.test(sent.body.toString('latin1')));
check('media part carries the exact bytes', sent.body.includes(Buffer.concat([Buffer.from('\r\n\r\n'), text, Buffer.from('\r\n--')])));
check('result is the attachmentDataRef',
  JSON.stringify(r.value) === JSON.stringify({ attachmentDataRef: { resourceName: 'media-ref-1', attachmentUploadToken: 'upload-token-1' } }));

section('upload_media: path, no mimeType');
const sourceBytes = randomBytes(3 * MIB + 17);
const source = join(files, 'source.bin');
await writeFile(source, sourceBytes);
r = await call('upload_media', { parent: 'spaces/AAA', filename: 'source.bin', path: source });
sent = r.sent[0];
show('result', r.value ?? r.text);
check('media part defaults to application/octet-stream', /content-type: application\/octet-stream\r\n/i.test(sent.body.subarray(0, 600).toString('latin1')));
check('media part carries the file bytes (3 MiB + 17, sha256 compared)',
  sent.body.includes(sourceBytes), `sha256 ${sha256(sourceBytes).slice(0, 16)}`);
check('source file is unchanged', sha256(await readFile(source)) === sha256(sourceBytes));
check('nothing else was written beside it', (await readdir(files)).join(',') === 'source.bin');

section('upload_media: a zero-byte file, and answers without a reference');
const emptyFile = join(files, 'empty.bin');
await writeFile(emptyFile, '');
r = await call('upload_media', { parent: 'spaces/AAA', filename: 'empty.bin', path: emptyFile });
sent = r.sent[0];
show('request line', sent ? `${sent.method} ${sent.url}` : 'no request');
show('body', sent?.body.toString('latin1'));
check('a zero-byte file still goes to the media upload path as multipart',
  !r.isError && r.sent.length === 1 && sent.url === '/upload/v1/spaces/AAA/attachments:upload?uploadType=multipart');
await rm(emptyFile);
r = await call('upload_media', { parent: 'spaces/BARE', filename: 'x.bin', base64Content: 'aGk=' });
show('Chat answers {}', r.value ?? r.text);
check('an answer without attachmentDataRef is returned as an empty object', !r.isError && JSON.stringify(r.value) === '{}');
r = await call('upload_media', { parent: 'spaces/DENIED', filename: 'x.bin', base64Content: 'aGk=' });
show('Chat answers 403', r.text);
check('a 403 on upload is an error that carries Chat\'s message, after one request',
  r.isError && r.sent.length === 1 && /The caller does not have permission/.test(r.text));

section('upload_media: refused before any request');
const refused = async (label, args, pattern) => {
  const out = await call('upload_media', { parent: 'spaces/AAA', filename: 'x.bin', ...args });
  show(label, out.text.split('\n').slice(0, 3).join(' | '));
  check(`${label}: error, no request`, out.isError && out.sent.length === 0 && pattern.test(out.text));
  return out;
};
await refused('both sources', { base64Content: 'aGk=', path: source }, /exactly one of base64Content or path/);
await refused('neither source', {}, /exactly one of base64Content or path/);
await refused('relative path', { path: 'relative.bin' }, /absolute path/);
await refused('unknown key', { base64Content: 'aGk=', typo: 1 }, /Unrecognized key/);
await refused('base64url alphabet', { base64Content: 'a-_=' }, /base64/i);
await refused('MIME type with parameters', { base64Content: 'aGk=', mimeType: 'text/plain; charset=utf-8' }, /MIME type/);
await refused('directory', { path: files }, /not a regular file/);
await refused('missing file', { path: join(files, 'absent.bin') }, /ENOENT/);
const fifo = join(files, 'pipe');
execFileSync('mkfifo', [fifo]);
const fifoCall = refused('FIFO with no writer', { path: fifo }, /not a regular file/);
const fifoStalled = await Promise.race([
  fifoCall.then(() => false),
  new Promise((resolve) => setTimeout(() => resolve(true), 5000)),
]);
if (fifoStalled) {
  // A blocking open never returns on its own; opening the write end lets it.
  show('FIFO with no writer', 'no answer after 5000 ms; the probe now opens the FIFO for writing to release the call');
  closeSync(openSync(fifo, constants.O_WRONLY | constants.O_NONBLOCK));
}
const fifoOut = await fifoCall;
check('the FIFO is refused without waiting for a writer', !fifoStalled && fifoOut.ms < 2000, `${fifoOut.ms} ms`);
await rm(fifo);
await refused('credential file', { path: tokenFile }, /may not reach the suite's credentials/);
const linkToToken = join(files, 'link-to-token');
await symlink(tokenFile, linkToToken);
await refused('symlink to a credential file', { path: linkToToken }, /may not reach the suite's credentials/);
await rm(linkToToken);
const outside = join(work, 'outside.bin');
await writeFile(outside, 'outside');
process.env.GOOGLE_MCP_FILES_DIR = files;
await refused('outside GOOGLE_MCP_FILES_DIR', { path: outside }, /outside GOOGLE_MCP_FILES_DIR/);
r = await call('upload_media', { parent: 'spaces/AAA', filename: 'source.bin', path: source });
check('inside GOOGLE_MCP_FILES_DIR is accepted', !r.isError && r.sent.length === 1);
delete process.env.GOOGLE_MCP_FILES_DIR;
for (const parent of ['spaces/AAA/messages/1', 'users/1', 'spaces/']) {
  const out = await call('upload_media', { parent, filename: 'x', base64Content: 'aGk=' });
  check(`parent ${JSON.stringify(parent)} is rejected, no request`, out.isError && out.sent.length === 0);
}
r = await call('upload_media', { parent: 'spaces/AAA', base64Content: 'aGk=' });
check('a missing filename is rejected, no request', r.isError && r.sent.length === 0);

section('upload_media: size limits');
const overInline = Buffer.alloc(25 * MIB + 1, 0x61).toString('base64');
r = await call('upload_media', { parent: 'spaces/AAA', filename: 'x.bin', base64Content: overInline });
show('25 MiB + 1 as base64Content', r.text);
check('base64Content over 25 MiB is refused, no request', r.isError && r.sent.length === 0 && /caps base64 uploads at 26214400 bytes \(25 MiB\)/.test(r.text));
const exactInline = Buffer.alloc(25 * MIB, 0x61).toString('base64');
r = await call('upload_media', { parent: 'spaces/AAA', filename: 'x.bin', base64Content: exactInline });
check('base64Content of exactly 25 MiB is uploaded', !r.isError && r.sent.length === 1 && r.sent[0].body.length > 25 * MIB);
const sparse = join(files, 'sparse.bin');
await writeFile(sparse, '');
await truncate(sparse, 200 * MIB + 1);
r = await call('upload_media', { parent: 'spaces/AAA', filename: 'sparse.bin', path: sparse });
show('200 MiB + 1 file', r.text);
check('file over 200 MiB is refused, no request', r.isError && r.sent.length === 0 && /Attachment file is 209715201 bytes; this server caps attachment file uploads at 209715200 bytes \(200 MiB\)/.test(r.text));
await truncate(sparse, 200 * MIB);
r = await call('upload_media', { parent: 'spaces/AAA', filename: 'sparse.bin', path: sparse });
check('file of exactly 200 MiB is uploaded', !r.isError && r.sent.length === 1 && r.sent[0].body.length > 200 * MIB,
  `request body ${r.sent[0]?.body.length} bytes`);
// A size no read could satisfy: refused from the file's status alone, before
// any byte is read (a read of 8 GiB would fail differently, or take long).
await truncate(sparse, 8 * 1024 * MIB);
r = await call('upload_media', { parent: 'spaces/AAA', filename: 'sparse.bin', path: sparse });
show('8 GiB sparse file', `${r.text}  [${r.ms} ms]`);
check('an 8 GiB file is refused by its size before it is read, no request',
  r.isError && r.sent.length === 0 && /Attachment file is 8589934592 bytes; this server caps attachment file uploads/.test(r.text) && r.ms < 2000, `${r.ms} ms`);
await rm(sparse);
requests.length = 0;

// ------------------------------------------------------------------ download
section('download_media: inline');
r = await call('download_media', { resourceName: 'ok' });
show('client asked for', asked.at(-1));
show('request line', `${r.sent[0].method} ${r.sent[0].url}`);
show('result keys', Object.keys(r.value));
check('GET /v1/media/ok?alt=media', r.sent.length === 1 && r.sent[0].method === 'GET' && r.sent[0].url === '/v1/media/ok?alt=media');
check('client asked for chat.googleapis.com', asked.at(-1) === 'GET https://chat.googleapis.com/v1/media/ok');
check('size and standard base64 round-trip to the served bytes',
  r.value.size === served.length && sha256(Buffer.from(r.value.data, 'base64')) === sha256(served) && r.value.path === undefined,
  `sha256 ${sha256(served).slice(0, 16)}`);
check('data is standard base64, not base64url', /^[A-Za-z0-9+/]+=*$/.test(r.value.data));
r = await call('download_media', { resourceName: 'empty' });
show('an empty body', r.value ?? r.text);
check('an empty body is size 0 with empty data', !r.isError && r.value.size === 0 && r.value.data === '');

r = await call('download_media', { resourceName: 'spaces/AAA/messages/M.M/attachments/abc def' });
show('a name with slashes and a space is requested as', r.sent[0]?.url);

section('download_media: savePath');
const dest = join(files, 'made', 'here', 'out.bin');
r = await call('download_media', { resourceName: 'ok', savePath: dest });
show('result', r.value ?? r.text);
check('bytes on disk equal the served bytes; data omitted; parents created',
  !r.isError && r.value.data === undefined && r.value.size === served.length && sha256(await readFile(dest)) === sha256(served));
check('returned path is the file written', r.value?.path === dest);
check('the directory holds only the saved file (no .part file)', (await readdir(join(files, 'made', 'here'))).join(',') === 'out.bin');
await writeFile(dest, 'previous, longer content '.repeat(1000));
r = await call('download_media', { resourceName: 'ok', savePath: dest });
check('an existing file is replaced by the whole media, not appended to', sha256(await readFile(dest)) === sha256(served));
const emptyDest = join(files, 'made', 'here', 'empty.bin');
r = await call('download_media', { resourceName: 'empty', savePath: emptyDest });
check('an empty body is saved as an empty file', !r.isError && r.value.size === 0 && (await lstat(emptyDest)).size === 0);
await rm(emptyDest);

section('download_media: size limits over a real stream');
r = await call('download_media', { resourceName: 'exact-inline' });
check('exactly 25 MiB inline is returned', !r.isError && r.value.size === 25 * MIB, `size ${r.value?.size}`);
r = await call('download_media', { resourceName: 'over-inline' });
show('64 MiB offered inline', r.text);
await settle();
show('server side', streamed['over-inline']);
check('inline download is refused past 25 MiB', r.isError && /caps base64 downloads at 26214400 bytes \(25 MiB\)/.test(r.text));
check('the response was abandoned before the server finished sending', streamed['over-inline'].clientClosedEarly, `server wrote ${streamed['over-inline'].written} of ${streamed['over-inline'].offered}`);
const bigDir = join(files, 'big');
const big = join(bigDir, 'big.bin');
r = await call('download_media', { resourceName: 'exact-file', savePath: big });
check('exactly 200 MiB is saved to disk', !r.isError && r.value.size === 200 * MIB && (await lstat(big)).size === 200 * MIB, `size ${r.value?.size}`);
const kept = 'the file that was here before\n';
await writeFile(big, kept);
r = await call('download_media', { resourceName: 'over-file', savePath: big });
show('264 MiB offered to savePath, over an existing file', r.text);
await settle();
show('server side', streamed['over-file']);
check('saved download is refused past 200 MiB', r.isError && /caps file downloads at 209715200 bytes \(200 MiB\)/.test(r.text));
check('the error says the path is as it was', /failed, and that path is as it was/.test(r.text));
check('the file that was at savePath still holds its old content', (await textAt(big)) === kept);
check('no .part file is left beside it', (await partFiles(bigDir)).length === 0, (await readdir(bigDir)).join(','));
check('the response was abandoned before the server finished sending', streamed['over-file'].clientClosedEarly, `server wrote ${streamed['over-file'].written} of ${streamed['over-file'].offered}`);
await rm(bigDir, { recursive: true, force: true });

section('download_media: a failed transfer leaves savePath as it was');
const partialDir = join(files, 'partial');
const partial = join(partialDir, 'cut.bin');
await mkdir(partialDir);
await writeFile(partial, kept);
r = await call('download_media', { resourceName: 'truncated', savePath: partial });
show('connection cut mid-body, over an existing file', r.text);
check('a download cut mid-stream is an error', r.isError && /failed, and that path is as it was/.test(r.text));
check('the existing file still holds its old content', (await textAt(partial)) === kept);
check('no .part file is left beside it', (await partFiles(partialDir)).length === 0, (await readdir(partialDir)).join(','));
const fresh = join(files, 'fresh', 'dir', 'cut.bin');
r = await call('download_media', { resourceName: 'truncated', savePath: fresh });
show('connection cut mid-body, new path in a new directory', r.text);
check('no file is created at savePath', r.isError && !(await exists(fresh)));
show('what the failed transfer left under the new directory', (await exists(join(files, 'fresh', 'dir'))) ? await readdir(join(files, 'fresh', 'dir')) : 'directory not created');
r = await call('download_media', { resourceName: 'truncated' });
check('a download cut mid-stream inline is an error', r.isError, r.text.slice(0, 80));

section('download_media: the body fails before its first byte (headers, then a dropped connection)');
for (const delay of [0, 1, 5, 20]) {
  const early = join(files, 'early', `d${delay}`, 'a', 'b', 'c', 'd', 'e', 'out.bin');
  r = await call('download_media', { resourceName: `cut-after-headers-${delay}`, savePath: early });
  await settle();
  show(`dropped ${delay} ms after the headers`, r.text);
  check(`dropped ${delay} ms after the headers: an ordinary error, no file`, r.isError && !(await exists(early)));
}
check('no uncaught exception or unhandled rejection so far', unheard.length === 0, unheard.join('; ') || 'none');

section('download_media: Chat refuses the request');
const denied = join(files, 'never', 'made', 'denied.bin');
r = await call('download_media', { resourceName: 'denied', savePath: denied });
show('403 with savePath', r.text);
check('a rejected request creates no file and no parent directory', r.isError && !(await exists(join(files, 'never'))));
check('the 403 message reaches the caller', /The caller does not have permission/.test(r.text));
await writeFile(partial, kept);
r = await call('download_media', { resourceName: 'denied', savePath: partial });
check('a rejected request leaves an existing file at savePath untouched', r.isError && (await textAt(partial)) === kept && (await partFiles(partialDir)).length === 0);
r = await call('download_media', { resourceName: 'missing' });
show('404 inline', r.text);
check('the 404 message reaches the caller', r.isError && /Requested entity was not found/.test(r.text));

section('download_media: refused before any request');
const refusedDownload = async (label, args, pattern) => {
  const out = await call('download_media', args);
  show(label, out.text.split('\n').slice(0, 3).join(' | '));
  check(`${label}: error, no request`, out.isError && out.sent.length === 0 && pattern.test(out.text));
};
await refusedDownload('relative savePath', { resourceName: 'ok', savePath: 'out.bin' }, /absolute path/);
await refusedDownload('empty resourceName', { resourceName: '' }, /resourceName/);
await refusedDownload('unknown key', { resourceName: 'ok', typo: 1 }, /Unrecognized key/);
await refusedDownload('savePath that is a directory', { resourceName: 'ok', savePath: partialDir }, /it is a directory, and savePath must name a file/);
await refusedDownload('savePath on a credential file', { resourceName: 'ok', savePath: tokenFile }, /may not reach the suite's credentials/);
await refusedDownload('savePath inside the config directory', { resourceName: 'ok', savePath: join(configDir, 'new', 'file.bin') }, /may not reach the suite's credentials/);
const sneaky = join(files, 'sneaky');
await symlink(tokenFile, sneaky);
await refusedDownload('savePath that is a symlink to a credential file', { resourceName: 'ok', savePath: sneaky }, /may not reach the suite's credentials/);
const sneakyDir = join(files, 'sneaky-dir');
await symlink(configDir, sneakyDir);
await refusedDownload('savePath under a symlink to the config directory', { resourceName: 'ok', savePath: join(sneakyDir, 'x.bin') }, /may not reach the suite's credentials/);
check('the credential file is untouched', (await readFile(tokenFile, 'utf8')) === '{"refresh_token":"fake-refresh"}');
check('nothing was created in the config directory', (await readdir(configDir)).join(',') === 'tokens' && (await readdir(join(configDir, 'tokens'))).join(',') === 'probe.json');
process.env.GOOGLE_MCP_FILES_DIR = files;
await refusedDownload('savePath outside GOOGLE_MCP_FILES_DIR', { resourceName: 'ok', savePath: join(work, 'escape.bin') }, /outside GOOGLE_MCP_FILES_DIR/);
check('nothing was written outside', !existsSync(join(work, 'escape.bin')));
r = await call('download_media', { resourceName: 'ok', savePath: join(files, 'inside.bin') });
check('savePath inside GOOGLE_MCP_FILES_DIR is written', !r.isError && sha256(await readFile(join(files, 'inside.bin'))) === sha256(served));
delete process.env.GOOGLE_MCP_FILES_DIR;

section('download_media: a savePath that is a symlink to an ordinary file');
const linkTarget = join(files, 'link-target.bin');
const link = join(files, 'link.bin');
await writeFile(linkTarget, kept);
await symlink(linkTarget, link);
r = await call('download_media', { resourceName: 'ok', savePath: link });
show('result', r.value ?? r.text);
show('the link afterwards', (await lstat(link)).isSymbolicLink() ? `still a symlink to ${await readlink(link)}` : 'replaced by a regular file');
check('the returned path is the resolved file, and that file holds the media',
  !r.isError && r.value.path === linkTarget && sha256(await readFile(linkTarget)) === sha256(served));

section('download_media: resource names that try to leave /v1/media/');
for (const resourceName of ['../spaces/AAA/messages', 'ok/../../spaces', 'ok?alt=json&x=', 'ok#fragment']) {
  const out = await call('download_media', { resourceName });
  show(JSON.stringify(resourceName), out.sent.length ? `requested ${out.sent[0].url}` : `no request: ${out.text.slice(0, 160)}`);
}

await client.close();
fake.closeAllConnections?.();
await new Promise((resolve) => fake.close(resolve));
const leftParts = execFileSync('find', [work, '-name', '*.part'], { encoding: 'utf8' }).trim();
await rm(work, { recursive: true, force: true });
section('totals');
check('no .part file anywhere under the work directory at the end', leftParts === '', leftParts || 'none');
check('every request the client made was addressed to chat.googleapis.com and answered on loopback',
  refusedElsewhere.length === 0 && asked.every((line) => / https:\/\/chat\.googleapis\.com\//.test(line)),
  `${asked.length} requests; ${refusedElsewhere.length} addressed elsewhere`);
check('no uncaught exception or unhandled rejection in the whole run', unheard.length === 0, unheard.join('; ') || 'none');
console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
