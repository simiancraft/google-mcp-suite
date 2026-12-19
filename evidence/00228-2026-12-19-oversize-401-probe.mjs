// What the BUILT download_media_item handler (dist/) does with an HTTP 401
// whose body is larger than the 25 MiB transfer ceiling, over a real local
// HTTP socket, with the real google-auth-library OAuth2Client.
//
// gaxios reads the whole body of a status it rejects into the error message.
// 401 is the one status this handler lets gaxios reject (so the client can
// refresh the access token), so a 401 body is the one body no cap applied to.
// Each row records what the caller got (error class, status, message length)
// and what the server saw (bytes it had written when the client closed).
//
// The handler only ever requests https://lh3.googleusercontent.com, so the
// transport is wrapped in one place: a request to that origin is recorded and
// re-pointed at a local server; the token endpoint gets a canned answer; a
// request to any other origin is recorded and refused. Nothing reaches Google.
//
// Two transports, the same cases:
//   node-fetch  what gaxios 8 uses when the suite configures no fetch
//   undici      Node's global fetch (web streams)
// A last section calls the tool through the built MCP server, to show the
// text a tools/call result carries.
//
// usage: node oversize-401-probe.mjs <checkout with node_modules and dist built> <port>
import { createHash } from 'node:crypto';
import http from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, portArg] = process.argv.slice(2);
const port = Number(portArg);
const at = (p) => pathToFileURL(join(root, p)).href;
const { handler } = await import(at('dist/photos/methods/download_media_item/handler.js'));
const { schema } = await import(at('dist/photos/methods/download_media_item/schema.js'));
const { createServer } = await import(at('dist/lib/server.js'));
const { service } = await import(at('dist/photos/service.js'));
const { Client } = await import(at('node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'));
const { InMemoryTransport } = await import(at('node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js'));
const { OAuth2Client } = await import(at('node_modules/google-auth-library/build/src/index.js'));
const nodeFetch = (await import(at('node_modules/node-fetch/src/index.js'))).default;

const MEDIA = 'https://lh3.googleusercontent.com';
const MIB = 1024 * 1024;
const BIG = 27 * MIB; // over the 25 MiB ceiling; the size the review measured
const HUGE = 200 * MIB;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
const photo = Buffer.alloc(300_000, 0);
for (let i = 0; i < photo.length; i++) photo[i] = (i * 31 + 7) & 0xff;

// ---- the local stand-in for the media host --------------------------------
const served = [];
const server = http.createServer((req, res) => {
  const entry = { path: req.url, authorization: req.headers.authorization ?? null, sent: 0 };
  served.push(entry);
  const fresh = req.headers.authorization === 'Bearer fresh-access';
  const ok = () => {
    entry.status = 200;
    entry.sent = photo.length;
    res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': photo.length });
    res.end(photo);
  };
  // An ASCII body of `total` bytes, written until the client leaves.
  const flood = (status, total, declared) => {
    entry.status = status;
    entry.offered = total;
    res.writeHead(status, { 'content-type': 'text/plain', ...(declared ? { 'content-length': total } : {}) });
    const chunk = Buffer.alloc(256 * 1024, 0x41);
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
  };
  switch (req.url) {
    case '/p/declared401=d':
      return flood(401, BIG, true);
    case '/p/undeclared401=d':
      return flood(401, BIG, false);
    case '/p/huge401=d':
      return flood(401, HUGE, false);
    case '/p/stale-then-ok=d':
      return fresh ? ok() : flood(401, BIG, false);
    case '/p/always401=d':
      return flood(401, BIG, false);
    case '/p/empty401-then-ok=d': {
      if (fresh) return ok();
      entry.status = 401;
      res.writeHead(401, { 'content-length': 0 });
      return res.end();
    }
    case '/p/big403=d':
      return flood(403, BIG, false);
    default:
      entry.status = 404;
      res.writeHead(404, {});
      return res.end('no such fixture');
  }
});
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

// ---- the wrapped transports ------------------------------------------------
function transport(realFetch, calls) {
  return async (url, init) => {
    const target = new URL(String(url));
    const authorization = new Headers(init?.headers).get('authorization');
    const call = { url: target.href, method: init?.method, authorization };
    calls.push(call);
    if (target.href === 'https://oauth2.googleapis.com/token') {
      call.note = 'canned token response';
      return Response.json({ access_token: 'fresh-access', expires_in: 3600 });
    }
    if (target.origin !== MEDIA) {
      call.note = 'LEFT THE MEDIA HOST; refused by the probe';
      throw new Error(`probe: request to ${target.origin} never leaves this process`);
    }
    return realFetch(`http://127.0.0.1:${port}${target.pathname}${target.search}`, init);
  };
}
const requestLines = (calls) =>
  calls.map((c) => `${c.method} ${c.url} [${c.authorization}]${c.note ? ` (${c.note})` : ''}`);
const serverLines = (entries) =>
  entries.map((s) => {
    const line = `${s.status} ${s.path} [${s.authorization}]`;
    return s.offered === undefined
      ? `${line} sent=${s.sent}`
      : `${line} offered=${s.offered} sent=${s.sent} clientClosedEarly=${s.clientClosedEarly}`;
  });
// A long message is shown by its length and its two ends, never in full.
const excerpt = (text) => (text.length <= 160 ? text : `${text.slice(0, 40)}... (${text.length} characters) ...${text.slice(-20)}`);
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

const item = (name) => ({
  id: name,
  type: 'PHOTO',
  mediaFile: { baseUrl: `${MEDIA}/p/${name}`, mimeType: 'image/jpeg', filename: `${name}.jpg` },
});
const REFRESH = { refresh_token: 'fake-refresh' };
const cases = [
  ['401, 27 MiB body with Content-Length, no refresh token', 'declared401', {}],
  ['401, 27 MiB body without Content-Length, no refresh token', 'undeclared401', {}],
  ['401, 200 MiB body without Content-Length, no refresh token', 'huge401', {}],
  ['401 with a 27 MiB body, then 200 once the token is refreshed', 'stale-then-ok', REFRESH],
  ['401 with a 27 MiB body before and after the refresh', 'always401', REFRESH],
  ['401 with an empty body, then 200 once the token is refreshed', 'empty401-then-ok', REFRESH],
  // The library retries a 401 only when the credentials carry no expiry date
  // (or forceRefreshOnFailure is set); with one in the future, the 401 is final.
  ['401 with a 27 MiB body, refresh token present, expiry date an hour ahead', 'stale-then-ok', { ...REFRESH, expiry_date: Date.now() + 3_600_000 }],
  ['403 with a 27 MiB body, refresh token present', 'big403', REFRESH],
];

const report = {
  node: process.version,
  ceilingBytes: 25 * MIB,
  bodyBytes: { '27 MiB': BIG, '200 MiB': HUGE },
  transports: {},
};
for (const [name, realFetch] of [
  ['node-fetch', nodeFetch],
  ['undici', globalThis.fetch],
]) {
  const rows = [];
  for (const [label, fixture, credentials] of cases) {
    const calls = [];
    const client = new OAuth2Client({
      transporterOptions: { fetchImplementation: transport(realFetch, calls) },
    });
    client.setCredentials({ access_token: 'fake-access', ...credentials });
    const before = served.length;
    const row = { case: label };
    const started = Date.now();
    try {
      const result = schema.output.parse(await handler(client, schema.input.parse({ mediaItem: item(fixture) })));
      row.result = { id: result.id, size: result.size, dataEqualsServedBytes: sha(Buffer.from(result.data, 'base64url')) === sha(photo) };
    } catch (error) {
      const message = String(error?.message);
      row.error = {
        class: error?.constructor?.name,
        status: error?.status ?? error?.response?.status ?? null,
        messageLength: message.length,
        message: excerpt(message),
      };
    }
    row.milliseconds = Date.now() - started;
    row.requests = requestLines(calls);
    await settle();
    row.serverSaw = serverLines(served.slice(before));
    rows.push(row);
  }
  report.transports[name] = rows;
}

// ---- the same failure through the built MCP server --------------------------
{
  const calls = [];
  const account = new OAuth2Client({ transporterOptions: { fetchImplementation: transport(nodeFetch, calls) } });
  account.setCredentials({ access_token: 'fake-access' });
  const mcpServer = await createServer({ ...service, client: async () => account }, 'probe');
  const mcp = new Client({ name: 'oversize-401-probe', version: '0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await mcpServer.connect(serverSide);
  await mcp.connect(clientSide);
  const rows = [];
  for (const [label, fixture] of [
    ['401, 27 MiB body with Content-Length', 'declared401'],
    ['401, 27 MiB body without Content-Length', 'undeclared401'],
  ]) {
    const before = served.length;
    const seen = calls.length;
    const result = await mcp.callTool({ name: 'download_media_item', arguments: { mediaItem: item(fixture) } });
    const text = result.content.map((part) => part.text ?? '').join('');
    await settle();
    rows.push({
      case: label,
      isError: result.isError ?? false,
      resultJsonLength: JSON.stringify(result).length,
      textLength: text.length,
      text: excerpt(text),
      requests: requestLines(calls.slice(seen)),
      serverSaw: serverLines(served.slice(before)),
    });
  }
  report.throughTheMcpServer = {
    layer: 'MCP client -> createServer(dist/photos/service.js) -> handler -> google-auth-library -> node-fetch -> 127.0.0.1',
    rows,
  };
  await mcp.close();
}

await new Promise((resolve) => {
  server.closeAllConnections();
  server.close(resolve);
});
console.log(JSON.stringify(report, null, 2));
