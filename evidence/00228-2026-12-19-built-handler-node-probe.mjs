// Drives the BUILT download_media_item handler (dist/, the published artifact)
// under Node over a real local HTTP socket.
//
// The handler only ever requests https://lh3.googleusercontent.com, so the
// transport is wrapped in one place: a request to that origin is recorded and
// re-pointed at a local server; a request to any other origin is recorded and
// refused without touching the network. Nothing in this script reaches Google.
//
// Two transports are exercised with the same cases:
//   node-fetch  the fetch gaxios 8 picks by default under Node when no
//               fetchImplementation is configured (src/auth/client.ts builds
//               `new OAuth2Client(id, secret, redirectUri)` with none)
//   undici      Node's global fetch, which returns web streams like the fake
//               fetch in handler.test.ts
//
// usage: node node-probe.mjs <worktree> <port>
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, portArg] = process.argv.slice(2);
const port = Number(portArg);
const at = (p) => pathToFileURL(join(root, p)).href;
const { handler } = await import(at('dist/photos/methods/download_media_item/handler.js'));
const { schema } = await import(at('dist/photos/methods/download_media_item/schema.js'));
const { OAuth2Client } = await import(at('node_modules/google-auth-library/build/src/index.js'));
const nodeFetch = (await import(at('node_modules/node-fetch/src/index.js'))).default;

const MEDIA = 'https://lh3.googleusercontent.com';
const MIB = 1024 * 1024;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
const photo = Buffer.alloc(300_000, 0);
for (let i = 0; i < photo.length; i++) photo[i] = (i * 31 + 7) & 0xff;
const scaled = photo.subarray(0, 40_000);
const clip = Buffer.concat([photo, photo]);

// ---- the local stand-in for the media host --------------------------------
const served = [];
const server = http.createServer((req, res) => {
  const entry = { path: req.url, authorization: req.headers.authorization ?? null, sent: 0 };
  served.push(entry);
  const send = (status, headers, body) => {
    res.writeHead(status, headers);
    res.end(body);
    entry.status = status;
    entry.sent = body?.length ?? 0;
  };
  const to = (location, status = 302) => send(status, { location });
  switch (req.url) {
    case '/p/plate=d':
      return send(200, { 'content-type': 'image/jpeg', 'content-length': photo.length }, photo);
    case '/p/plate=w1200-h900':
      return send(200, { 'content-type': 'image/jpeg', 'content-length': scaled.length }, scaled);
    case '/p/clip=dv':
      return send(200, { 'content-type': 'video/mp4', 'content-length': clip.length }, clip);
    case '/p/hop=d':
      return to('/p/plate=d');
    case '/p/away=d':
      return to('https://evil.example/steal');
    case '/p/video-host=dv':
      return to('https://video-downloads.googleusercontent.com/moved');
    case '/p/downgrade=d':
      return to('http://lh3.googleusercontent.com/p/plate=d');
    case '/p/userinfo=d':
      return to('https://user:secret@lh3.googleusercontent.com/p/plate=d');
    case '/p/stale-token=d':
      return req.headers.authorization === 'Bearer fresh-access'
        ? send(200, { 'content-length': photo.length }, photo)
        : send(401, { 'content-type': 'text/plain' }, Buffer.from('unauthorized'));
    case '/p/expired=d':
      return send(403, { 'content-type': 'text/plain' }, Buffer.from('expired'));
    case '/p/declared-big=d': {
      // Declares one byte over the ceiling, then streams until the client leaves.
      entry.status = 200;
      res.writeHead(200, { 'content-length': 25 * MIB + 1 });
      return pump(res, entry, 25 * MIB + 1);
    }
    case '/p/endless=d': {
      // No Content-Length; would send 200 MiB if the client kept reading.
      entry.status = 200;
      res.writeHead(200, {});
      return pump(res, entry, 200 * MIB);
    }
    default:
      return send(404, {}, Buffer.from('no such fixture'));
  }
});
function pump(res, entry, total) {
  const chunk = Buffer.alloc(256 * 1024, 1);
  entry.clientClosedEarly = false;
  res.on('close', () => {
    if (entry.sent < total) entry.clientClosedEarly = true;
  });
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
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

// ---- the wrapped transports ------------------------------------------------
function transport(realFetch, calls) {
  return async (url, init) => {
    const target = new URL(String(url));
    const authorization = new Headers(init?.headers).get('authorization');
    const call = { url: target.href, method: init?.method, authorization, redirect: init?.redirect };
    calls.push(call);
    if (target.href === 'https://oauth2.googleapis.com/token') {
      call.answeredByProbe = true;
      return Response.json({ access_token: 'fresh-access', expires_in: 3600 });
    }
    if (target.origin !== MEDIA) {
      call.refusedByProbe = true;
      throw new Error(`probe: request to ${target.origin} never leaves this process`);
    }
    // One fixture points at a port nothing listens on: a transport failure.
    const to = target.pathname.startsWith('/p/unreachable') ? 9 : port;
    return realFetch(`http://127.0.0.1:${to}${target.pathname}${target.search}`, init);
  };
}

const item = (name, extra = {}) => ({
  id: name,
  type: 'PHOTO',
  mediaFile: { baseUrl: `${MEDIA}/p/${name}`, mimeType: 'image/jpeg', filename: `${name}.jpg` },
  ...extra,
});
const clipItem = (name) => ({
  id: name,
  type: 'VIDEO',
  mediaFile: {
    baseUrl: `${MEDIA}/p/${name}`,
    mediaFileMetadata: { videoMetadata: { fps: 30, processingStatus: 'READY' } },
  },
});

const dir = await mkdtemp(join(tmpdir(), 'prove-228-'));
const cases = [
  ['original photo (=d), inline', { mediaItem: item('plate') }],
  ['scaled image (=w1200-h900), inline', { mediaItem: item('plate'), width: 1200, height: 900 }],
  ['READY video (=dv), inline', { mediaItem: clipItem('clip') }],
  ['original photo to savePath', { mediaItem: item('plate'), savePath: join(dir, 'nested', 'plate.jpg') }],
  ['redirect that stays on the media host', { mediaItem: item('hop') }],
  ['redirect to another host', { mediaItem: item('away') }],
  ['redirect to video-downloads.googleusercontent.com', { mediaItem: clipItem('video-host') }],
  ['redirect that downgrades to http', { mediaItem: item('downgrade') }],
  ['redirect to a URL with userinfo', { mediaItem: item('userinfo') }],
  ['expired base URL (HTTP 403)', { mediaItem: item('expired') }],
  ['declared size one byte over 25 MiB', { mediaItem: item('declared-big') }],
  ['undeclared endless body', { mediaItem: item('endless') }],
  ['401, with a refresh token', { mediaItem: item('stale-token') }, { refresh_token: 'fake-refresh' }],
  ['401, without a refresh token', { mediaItem: item('stale-token') }],
  ['transport failure (nothing listening)', { mediaItem: item('unreachable') }],
];

const report = { node: process.version, transports: {} };
let inlineSha;
for (const [name, realFetch] of [
  ['node-fetch', nodeFetch],
  ['undici', globalThis.fetch],
]) {
  const rows = [];
  for (const [label, input, credentials] of cases) {
    const calls = [];
    const client = new OAuth2Client({
      transporterOptions: { fetchImplementation: transport(realFetch, calls) },
    });
    client.setCredentials({ access_token: 'fake-access', ...credentials });
    const before = served.length;
    const row = { case: label };
    try {
      const result = schema.output.parse(await handler(client, schema.input.parse(input)));
      row.result = { id: result.id, size: result.size };
      if (result.data !== undefined) {
        row.result.dataSha256 = sha(Buffer.from(result.data, 'base64url'));
        if (label.startsWith('original photo (=d)')) inlineSha = row.result.dataSha256;
      }
      if (result.path !== undefined) {
        row.result.path = result.path.replace(dir, '<tmp>');
        row.result.hasData = 'data' in result;
        row.result.fileSha256 = sha(await readFile(result.path));
        row.result.fileEqualsInline = row.result.fileSha256 === inlineSha;
      }
    } catch (error) {
      row.error = `${error?.constructor?.name}: ${String(error?.message).replaceAll(dir, '<tmp>')}`;
      row.errorTextNamesTheBasePath = String(error?.message).includes('/p/');
    }
    row.requests = calls.map((c) => `${c.method} ${c.url} [${c.authorization}] redirect=${c.redirect}` + (c.refusedByProbe ? ' (LEFT THE MEDIA HOST)' : '') + (c.answeredByProbe ? ' (canned token response)' : ''));
    // Let the server observe the socket closing before reading its counters.
    await new Promise((resolve) => setTimeout(resolve, 150));
    row.serverSaw = served.slice(before).map((s) => {
      const line = `${s.status} ${s.path} [${s.authorization}] sent=${s.sent}`;
      return s.clientClosedEarly === undefined ? line : `${line} clientClosedEarly=${s.clientClosedEarly}`;
    });
    rows.push(row);
  }
  report.transports[name] = rows;
}
report.fixtures = { photoSha256: sha(photo), scaledSha256: sha(scaled), clipSha256: sha(clip) };

await rm(dir, { recursive: true, force: true });
await new Promise((resolve) => {
  server.closeAllConnections();
  server.close(resolve);
});
console.log(JSON.stringify(report, null, 2));
