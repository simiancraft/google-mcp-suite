// Read-bound probe for Chat's upload_media: what a `path` upload reads and
// holds when the file changes after the handler's size check.
// Usage: node --expose-gc read-bound-probe.mjs <repo-root> [work-parent]   (after `bun run build`)
//
// An MCP client talks over an in-memory transport to the server built from the
// Chat service definition in dist/. The Google client is the real
// @googleapis/chat client with a google-auth-library OAuth2Client and no
// fetchImplementation, as src/auth/oauth.ts builds it. Requests addressed to
// https://chat.googleapis.com are re-addressed to an HTTP server on 127.0.0.1
// that plays Chat; a request addressed anywhere else is refused and counted.
// The access token is the literal string "probe-token"; no account or
// credential is involved and nothing reaches Google.
//
// The three FileHandle methods a path upload can use (stat, read, readFile)
// are wrapped on the prototype every file handle shares. The wrappers count
// what the handler asks for and receives, and one of them runs a change to the
// file after the size check has its answer and before the handler sees it.
// The loopback server runs in a child process (this script, started with
// --chat) and does not keep an upload's bytes: it hashes the media part as it
// arrives. So the memory figure is the client side's alone: the MCP server,
// the handler, the Google client, and the HTTP transport. It is
// process.memoryUsage().arrayBuffers (every Buffer in this process), sampled
// every 2 ms and after every read, as a rise over its value just before the
// call. Resident memory is not reported: after the first large case the
// process reuses pages it already holds, so a rise in it says little.
import { fork } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  appendFileSync,
  closeSync,
  ftruncateSync,
  openSync,
  truncateSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { mkdir, mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (process.argv[2] === '--chat') await playChat();

// The child process: an HTTP server on 127.0.0.1 that plays Chat's upload
// endpoint and reports each request to the parent. It never returns.
async function playChat() {
  // Reads a multipart upload without keeping it: the bytes before the media
  // part and after it are kept (a few hundred bytes), and the media part, whose
  // length the probe announces in `expectMedia`, is hashed as it arrives.
  let expectMedia = 0;
  const fake = createHttpServer(async (req, res) => {
    const record = { method: req.method, url: req.url, headers: req.headers, total: 0 };
    let head = Buffer.alloc(0);
    let mediaStart = -1;
    let remaining = expectMedia;
    const hash = createHash('sha256');
    const tail = [];
    for await (let chunk of req) {
      record.total += chunk.length;
      if (mediaStart < 0) {
        head = Buffer.concat([head, chunk]);
        const first = head.indexOf('\r\n\r\n');
        const second = first < 0 ? -1 : head.indexOf('\r\n\r\n', first + 4);
        if (second < 0) continue;
        mediaStart = second + 4;
        chunk = head.subarray(mediaStart);
        head = head.subarray(0, mediaStart);
      }
      const mine = chunk.subarray(0, Math.min(remaining, chunk.length));
      hash.update(mine);
      remaining -= mine.length;
      if (mine.length < chunk.length) tail.push(Buffer.from(chunk.subarray(mine.length)));
    }
    record.head = head.toString('latin1');
    record.mediaBytes = expectMedia - remaining;
    record.mediaSha256 = hash.digest('hex');
    record.tail = Buffer.concat(tail).toString('latin1');
    process.send({ type: 'request', record });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        attachmentDataRef: { resourceName: 'media-ref-1', attachmentUploadToken: 'upload-token-1' },
      }),
    );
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
  process.on('message', (message) => {
    if (message.type === 'expect') {
      expectMedia = message.length;
      process.send({ type: 'expecting' });
    }
    if (message.type === 'flush') process.send({ type: 'flushed' });
  });
  process.on('disconnect', () => process.exit(0));
  process.send({ type: 'listening', port });
  await new Promise(() => {});
}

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
const { MAX_MEDIA_BYTES } = await dist('chat/lib/limits.js');

const MIB = 1024 * 1024;
const LIMIT = MAX_MEDIA_BYTES;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const work = await mkdtemp(join(workParent, 'proof-358-read-'));
const clean = (text) => String(text).replaceAll(work, '<work>').replaceAll(root, '<repo>');
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(clean(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`));
};
const section = (title) => console.log(`\n=== ${title} ===`);
const show = (label, value) =>
  console.log(clean(`${label}: ${typeof value === 'string' ? value : JSON.stringify(value)}`));
const mib = (bytes) => `${(bytes / MIB).toFixed(1)} MiB`;

const unheard = [];
process.on('uncaughtException', (error) => unheard.push(`uncaughtException: ${error?.message}`));
process.on('unhandledRejection', (error) => unheard.push(`unhandledRejection: ${error?.message}`));

// ---------------------------------------------------------------- fake Chat
// Lives in a child process; see playChat() at the top of this file.
const chatProcess = fork(fileURLToPath(import.meta.url), ['--chat']);
const fromChat = (type) =>
  new Promise((resolve) => {
    const listener = (message) => {
      if (message.type !== type) return;
      chatProcess.off('message', listener);
      resolve(message);
    };
    chatProcess.on('message', listener);
  });
const { port } = await fromChat('listening');
const requests = [];
chatProcess.on('message', (message) => {
  if (message.type === 'request') requests.push(message.record);
});
// Tells the child how long the next media part is; resolves once it knows.
const expectMedia = async (length) => {
  const told = fromChat('expecting');
  chatProcess.send({ type: 'expect', length });
  await told;
};
// Resolves once every request the child has finished is in `requests`.
const requestsSettled = async () => {
  const flushed = fromChat('flushed');
  chatProcess.send({ type: 'flush' });
  await flushed;
};

const auth = new OAuth2Client('probe-client-id', 'probe-client-secret', 'http://localhost:3000');
auth.setCredentials({ access_token: 'probe-token', expiry_date: Date.now() + 3_600_000 });
const asked = [];
const refusedElsewhere = [];
const transporter = auth.transporter;
const send = transporter.request.bind(transporter);
transporter.request = (options) => {
  const original = new URL(String(options.url));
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
await writeFile(join(configDir, 'tokens', 'probe.json'), '{"refresh_token":"fake-refresh"}');
for (const key of ['GOOGLE_MCP_TOKEN', 'GOOGLE_MCP_CLIENT_SECRET', 'GOOGLE_MCP_FILES_DIR'])
  delete process.env[key];
process.env.GOOGLE_MCP_DIR = configDir;
process.env.GOOGLE_MCP_ACCOUNT = 'probe';

const google = chat({ version: 'v1', auth });
const mcp = await createServer({ ...service, client: async () => google }, 'probe');
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await mcp.connect(serverSide);
const client = new Client({ name: 'read-bound-probe', version: '0' });
await client.connect(clientSide);

// ------------------------------------------------------- the file handle watch
const probeFile = join(files, 'prototype.bin');
await writeFile(probeFile, '');
const handle = await open(probeFile);
const proto = Object.getPrototypeOf(handle);
await handle.close();
await rm(probeFile);
const real = { stat: proto.stat, read: proto.read, readFile: proto.readFile };
let watch = null;
const sample = () => {
  if (!watch) return;
  watch.peakArrayBuffers = Math.max(watch.peakArrayBuffers, process.memoryUsage().arrayBuffers);
};
proto.stat = async function (...args) {
  const stats = await real.stat.apply(this, args);
  if (watch) {
    watch.sizesAtCheck.push(stats.size);
    const change = watch.afterSizeCheck;
    watch.afterSizeCheck = undefined;
    change?.();
  }
  return stats;
};
proto.read = async function (buffer, offset, length, position) {
  if (!watch) return real.read.call(this, buffer, offset, length, position);
  watch.beforeEachRead?.(watch);
  if (!watch.buffers.has(buffer)) {
    watch.buffers.add(buffer);
    watch.allocatedForReads += buffer.length;
    watch.largestBuffer = Math.max(watch.largestBuffer, buffer.length);
  }
  watch.readCalls += 1;
  watch.askedFor += length;
  const give = watch.shortRead ? Math.min(length, watch.shortRead(watch.readCalls)) : length;
  const out = await real.read.call(this, buffer, offset, give, position);
  watch.bytesRead += out.bytesRead;
  if (out.bytesRead > 0 && out.bytesRead < length) watch.shortReads += 1;
  sample();
  return out;
};
proto.readFile = async function (...args) {
  const out = await real.readFile.apply(this, args);
  if (watch) {
    watch.readFileCalls += 1;
    watch.readFileBytes += out.length;
    sample();
  }
  return out;
};

// One upload_media call by path, with the watch armed for its duration.
async function upload(path, { afterSizeCheck, beforeEachRead, shortRead, media = 0 } = {}) {
  globalThis.gc?.();
  await new Promise((resolve) => setTimeout(resolve, 50));
  globalThis.gc?.();
  const before = process.memoryUsage();
  const sentBefore = requests.length;
  await expectMedia(media);
  watch = {
    afterSizeCheck,
    beforeEachRead,
    shortRead,
    sizesAtCheck: [],
    buffers: new Set(),
    allocatedForReads: 0,
    largestBuffer: 0,
    readCalls: 0,
    askedFor: 0,
    bytesRead: 0,
    shortReads: 0,
    readFileCalls: 0,
    readFileBytes: 0,
    peakArrayBuffers: before.arrayBuffers,
  };
  const timer = setInterval(sample, 2);
  const started = Date.now();
  const result = await client.callTool({
    name: 'upload_media',
    arguments: { parent: 'spaces/AAA', filename: 'probe.bin', path },
  });
  const ms = Date.now() - started;
  clearInterval(timer);
  await requestsSettled();
  const seen = watch;
  watch = null;
  seen.buffers = seen.buffers.size;
  const out = {
    isError: result.isError === true,
    text: result.content?.[0]?.text ?? '',
    sent: requests.slice(sentBefore),
    ms,
    sizeAtCheck: seen.sizesAtCheck[0],
    statCalls: seen.sizesAtCheck.length,
    readCalls: seen.readCalls,
    askedFor: seen.askedFor,
    bytesRead: seen.bytesRead,
    shortReads: seen.shortReads,
    buffers: seen.buffers,
    allocatedForReads: seen.allocatedForReads,
    largestBuffer: seen.largestBuffer,
    readFileCalls: seen.readFileCalls,
    readFileBytes: seen.readFileBytes,
    // Whichever way the file's bytes were obtained.
    fileBytesHeld: seen.bytesRead + seen.readFileBytes,
    arrayBuffersRise: seen.peakArrayBuffers - before.arrayBuffers,
  };
  show('  size at the check', out.sizeAtCheck ?? 'no stat call');
  show(
    '  read()',
    `${out.readCalls} calls into ${out.buffers} buffers totalling ${out.allocatedForReads} bytes (largest ${out.largestBuffer}); asked for ${out.askedFor}, received ${out.bytesRead}; ${out.shortReads} short of what was asked`,
  );
  show('  readFile()', `${out.readFileCalls} calls returning ${out.readFileBytes} bytes`);
  show('  array-buffer memory, rise at its peak during the call', `${mib(out.arrayBuffersRise)} (${out.arrayBuffersRise} bytes)`);
  show('  answer', `${out.isError ? 'error' : 'ok'} in ${out.ms} ms: ${out.text.split('\n')[0]}`);
  show(
    '  requests to Chat',
    out.sent.length === 0
      ? 'none'
      : out.sent
          .map((r) => `${r.method} ${r.url}, ${r.total} bytes, media part ${r.mediaBytes} bytes`)
          .join('; '),
  );
  return out;
}
const sparse = (name, size) => {
  const path = join(files, name);
  writeFileSync(path, '');
  if (size > 0) truncateSync(path, size);
  return path;
};
// The SHA-256 of `count` zero bytes, for the sparse files.
const zerosSha = (count) => {
  const hash = createHash('sha256');
  const block = Buffer.alloc(MIB);
  for (let left = count; left > 0; left -= block.length)
    hash.update(block.subarray(0, Math.min(left, block.length)));
  return hash.digest('hex');
};
const grewPast = (path) =>
  `Error: Attachment file ${path} grew past 209715200 bytes (200 MiB) while it was read; this server caps attachment file uploads at that size.`;
const mediaTail = (r) => /^\r\n--[^\r\n]+--(\r\n)?$/.test(r.tail);

section('environment');
show('node', process.version);
show('MAX_MEDIA_BYTES', LIMIT);
show('garbage collection exposed', typeof globalThis.gc === 'function');

// --------------------------------------------------------------------- cases
section('1. empty at the size check, 256 MiB when it is read (the case the review reproduced)');
{
  const path = sparse('grows-over.bin', 0);
  const r = await upload(path, { afterSizeCheck: () => truncateSync(path, 256 * MIB) });
  check('the size check saw an empty file', r.sizeAtCheck === 0);
  check('the call is refused and no request reaches Chat', r.isError && r.sent.length === 0);
  check('the refusal says the file grew past the limit while it was read', r.text === grewPast(path));
  check('the file bytes obtained are exactly the limit plus one', r.fileBytesHeld === LIMIT + 1, `${r.fileBytesHeld}`);
  check('read() was asked for exactly the limit plus one', r.askedFor === LIMIT + 1, `${r.askedFor}`);
  check('the buffers handed to read() total exactly the limit plus one', r.allocatedForReads === LIMIT + 1, `${r.allocatedForReads}`);
  check('no buffer handed to read() is larger than 1 MiB', r.largestBuffer === MIB, `${r.largestBuffer}`);
  check('readFile() was not called', r.readFileCalls === 0);
  check('array-buffer memory rose by less than the limit plus 8 MiB', r.arrayBuffersRise < LIMIT + 8 * MIB, mib(r.arrayBuffersRise));
}

section('2. exactly 200 MiB at the size check, one byte longer when it is read');
{
  const path = sparse('one-over.bin', LIMIT);
  const r = await upload(path, { afterSizeCheck: () => appendFileSync(path, 'x') });
  check('the size check saw exactly the limit', r.sizeAtCheck === LIMIT);
  check('the call is refused and no request reaches Chat', r.isError && r.sent.length === 0);
  check('the refusal says the file grew past the limit while it was read', r.text === grewPast(path));
  check('the file bytes obtained are exactly the limit plus one', r.fileBytesHeld === LIMIT + 1, `${r.fileBytesHeld}`);
}

section('3. a writer keeps appending while the file is read (4 MiB before every read, without end)');
{
  const path = sparse('keeps-growing.bin', 0);
  const fd = openSync(path, 'r+');
  let size = 0;
  const r = await upload(path, {
    beforeEachRead: () => {
      size += 4 * MIB;
      ftruncateSync(fd, size);
    },
  });
  closeSync(fd);
  check('the size check saw an empty file', r.sizeAtCheck === 0);
  check('the call is refused and no request reaches Chat', r.isError && r.sent.length === 0);
  check('the file bytes obtained are exactly the limit plus one', r.fileBytesHeld === LIMIT + 1, `${r.fileBytesHeld}`);
  check('the buffers handed to read() total exactly the limit plus one', r.allocatedForReads === LIMIT + 1, `${r.allocatedForReads}`);
}

section('4. 200 MiB + 1 at the size check: refused by its size, before any read');
{
  const path = sparse('over-at-check.bin', LIMIT + 1);
  const r = await upload(path);
  check('refused with the size it has, no request',
    r.isError && r.sent.length === 0 &&
      r.text === 'Error: Attachment file is 209715201 bytes; this server caps attachment file uploads at 209715200 bytes (200 MiB).');
  check('no byte of it was read', r.fileBytesHeld === 0 && r.readCalls === 0 && r.readFileCalls === 0);
}

section('5. empty at the size check, exactly 200 MiB when it is read: within the limit, uploaded');
{
  const path = sparse('grows-to-limit.bin', 0);
  const r = await upload(path, { afterSizeCheck: () => truncateSync(path, LIMIT), media: LIMIT });
  const sent = r.sent[0];
  check('one request, and the call succeeds', !r.isError && r.sent.length === 1);
  check('the media part is the 209715200 bytes the file held when it was read',
    sent?.mediaBytes === LIMIT && sent?.mediaSha256 === zerosSha(LIMIT) && mediaTail(sent), `sha256 ${sent?.mediaSha256.slice(0, 16)}`);
  check('the file bytes obtained are exactly the limit', r.fileBytesHeld === LIMIT, `${r.fileBytesHeld}`);
}

section('6. empty at the size check, 3 MiB + 17 random bytes when it is read: uploaded as read');
const random = randomBytes(3 * MIB + 17);
{
  const path = sparse('grows-within.bin', 0);
  const r = await upload(path, { afterSizeCheck: () => writeFileSync(path, random), media: random.length });
  const sent = r.sent[0];
  check('one request, and the call succeeds', !r.isError && r.sent.length === 1);
  check('the media part is exactly the bytes present when the file was read',
    sent?.mediaBytes === random.length && sent?.mediaSha256 === sha256(random) && mediaTail(sent), `sha256 ${sent?.mediaSha256.slice(0, 16)}`);
}

section('7. 5 MiB at the size check, cut to 1 MiB + 5 before it is read: uploaded as read');
{
  const path = join(files, 'shrinks.bin');
  writeFileSync(path, Buffer.concat([random, random]).subarray(0, 5 * MIB));
  const r = await upload(path, { afterSizeCheck: () => truncateSync(path, MIB + 5), media: MIB + 5 });
  const sent = r.sent[0];
  check('one request, and the call succeeds', !r.isError && r.sent.length === 1);
  check('the media part is the 1048581 bytes left in the file',
    sent?.mediaBytes === MIB + 5 && sent?.mediaSha256 === sha256(random.subarray(0, MIB + 5)) && mediaTail(sent));
}

section('8. short reads: every read() returns at most 333333 bytes, less than it was asked for');
{
  const path = join(files, 'short-reads.bin');
  writeFileSync(path, random);
  const r = await upload(path, { shortRead: () => 333_333, media: random.length });
  const sent = r.sent[0];
  check('reads came back short of what was asked', r.shortReads > 0, `${r.shortReads} of ${r.readCalls}`);
  check('one request, and the call succeeds', !r.isError && r.sent.length === 1);
  check('the media part is the whole file, byte for byte',
    sent?.mediaBytes === random.length && sent?.mediaSha256 === sha256(random) && mediaTail(sent), `sha256 ${sent?.mediaSha256.slice(0, 16)}`);
}

section('9. short reads of uneven length (1 to 700001 bytes) on a file that grew to 256 MiB');
{
  const path = sparse('short-and-growing.bin', 0);
  const r = await upload(path, {
    afterSizeCheck: () => truncateSync(path, 256 * MIB),
    shortRead: (n) => 1 + ((n * 7919) % 700_001),
  });
  check('reads came back short of what was asked', r.shortReads > 0, `${r.shortReads} of ${r.readCalls}`);
  check('the call is refused and no request reaches Chat', r.isError && r.sent.length === 0 && r.text === grewPast(path));
  check('the file bytes obtained are exactly the limit plus one', r.fileBytesHeld === LIMIT + 1, `${r.fileBytesHeld}`);
  check('the buffers handed to read() total exactly the limit plus one', r.allocatedForReads === LIMIT + 1, `${r.allocatedForReads}`);
}

section('10. small files: what is allocated for a file far under the limit');
{
  const empty = sparse('empty.bin', 0);
  let r = await upload(empty, { media: 0 });
  check('a zero-byte file is uploaded as a multipart request with an empty media part',
    !r.isError && r.sent.length === 1 && r.sent[0].mediaBytes === 0 && mediaTail(r.sent[0]) &&
      r.sent[0].url === '/upload/v1/spaces/AAA/attachments:upload?uploadType=multipart', `${r.sent[0]?.total} bytes`);
  const small = join(files, 'small.bin');
  writeFileSync(small, random.subarray(0, 17));
  r = await upload(small, { media: 17 });
  check('a 17-byte file is uploaded intact',
    !r.isError && r.sent[0]?.mediaBytes === 17 && r.sent[0]?.mediaSha256 === sha256(random.subarray(0, 17)));
  show('  buffers handed to read() for the 17-byte file', `${r.buffers}, ${r.allocatedForReads} bytes`);
}

section('11. a 200 MiB file of non-zero bytes that does not change: uploaded, with the memory it took');
{
  const path = join(files, 'full.bin');
  const fd = openSync(path, 'w');
  const hash = createHash('sha256');
  const block = Buffer.from(random.subarray(0, MIB));
  for (let i = 0; i < 200; i += 1) {
    block.writeUInt32LE(i, 0);
    writeSync(fd, block);
    hash.update(block);
  }
  closeSync(fd);
  const r = await upload(path, { media: LIMIT });
  const sent = r.sent[0];
  check('one request, and the call succeeds', !r.isError && r.sent.length === 1);
  check('the media part is the file, byte for byte',
    sent?.mediaBytes === LIMIT && sent?.mediaSha256 === hash.digest('hex') && mediaTail(sent), `sha256 ${sent?.mediaSha256.slice(0, 16)}`);
  show('  request body', `${sent?.total} bytes (${sent ? sent.total - LIMIT : '?'} of multipart framing)`);
  show('  array-buffer memory at its peak, against the limit', `${r.arrayBuffersRise - LIMIT} bytes over it (${(r.arrayBuffersRise / LIMIT).toFixed(4)} times the limit)`);
}

await client.close();
chatProcess.kill();
await rm(work, { recursive: true, force: true });
section('totals');
check('every request the client made was addressed to chat.googleapis.com and answered on loopback',
  refusedElsewhere.length === 0 && asked.every((line) => / https:\/\/chat\.googleapis\.com\//.test(line)),
  `${asked.length} requests; ${refusedElsewhere.length} addressed elsewhere`);
check('no uncaught exception or unhandled rejection in the whole run', unheard.length === 0, unheard.join('; ') || 'none');
console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
