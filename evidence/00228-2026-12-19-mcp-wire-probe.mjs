// Drives download_media_item through the BUILT Photos MCP server (dist/): the
// service definition from dist/photos/service.js wired by createServer() from
// dist/lib/server.js, called by an MCP client over the SDK's linked in-memory
// transport pair. Photos has no bin and no host registration yet, so this is
// the outermost layer that exists; each result is what tools/call returns.
//
// The account client is the real google-auth-library OAuth2Client over the
// real node-fetch (the fetch gaxios picks when the suite configures none),
// wrapped in one place: a request to https://lh3.googleusercontent.com is
// recorded and re-pointed at a local HTTP server; the Picker listing endpoint
// is answered with a canned page; a request to any other origin is recorded
// and refused. Nothing in this script reaches Google.
//
// usage: node wire-probe.mjs <checkout with node_modules and dist built> <port>
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, portArg] = process.argv.slice(2);
const port = Number(portArg);
const at = (p) => pathToFileURL(join(root, p)).href;
const { createServer } = await import(at('dist/lib/server.js'));
const { service } = await import(at('dist/photos/service.js'));
const { Client } = await import(at('node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'));
const { InMemoryTransport } = await import(at('node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js'));
const { OAuth2Client } = await import(at('node_modules/google-auth-library/build/src/index.js'));
const nodeFetch = (await import(at('node_modules/node-fetch/src/index.js'))).default;

const MEDIA = 'https://lh3.googleusercontent.com';
const MIB = 1024 * 1024;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
const photo = Buffer.alloc(300_000, 0);
for (let i = 0; i < photo.length; i++) photo[i] = (i * 31 + 7) & 0xff;
const scaled = photo.subarray(0, 40_000);
const clip = Buffer.concat([photo, photo]);

// A page as the Picker API returns it, plus one field Google does not document
// today, to show what the listing passes on.
const LISTING = {
  mediaItems: [
    {
      id: 'plate-1',
      createTime: '2026-08-02T15:00:00Z',
      type: 'PHOTO',
      futureField: 'not in the reference today',
      mediaFile: {
        filename: 'plate.jpg',
        mimeType: 'image/jpeg',
        baseUrl: `${MEDIA}/p/plate`,
        mediaFileMetadata: {
          width: 4032,
          height: 3024,
          cameraMake: 'Example',
          cameraModel: 'Phone',
          photoMetadata: { focalLength: 6.9, apertureFNumber: 1.8, isoEquivalent: 50, exposureTime: '0.008s' },
        },
      },
    },
    {
      id: 'clip-3',
      createTime: '2026-08-04T10:00:00Z',
      type: 'VIDEO',
      mediaFile: {
        filename: 'clip.mp4',
        mimeType: 'video/mp4',
        baseUrl: `${MEDIA}/p/clip`,
        mediaFileMetadata: { width: 1920, height: 1080, videoMetadata: { fps: 29.97, processingStatus: 'READY' } },
      },
    },
  ],
};

// ---- the local stand-in for the media host --------------------------------
const served = [];
const server = http.createServer((req, res) => {
  const entry = { path: req.url, authorization: req.headers.authorization ?? null };
  served.push(entry);
  const send = (status, headers, body) => {
    res.writeHead(status, headers);
    res.end(body);
    entry.status = status;
  };
  switch (req.url) {
    case '/p/plate=d':
      return send(200, { 'content-type': 'image/jpeg', 'content-length': photo.length }, photo);
    case '/p/plate=w1200-h900':
      return send(200, { 'content-type': 'image/jpeg', 'content-length': scaled.length }, scaled);
    case '/p/clip=dv':
      return send(200, { 'content-type': 'video/mp4', 'content-length': clip.length }, clip);
    case '/p/away=d':
      return send(302, { location: 'https://evil.example/steal' });
    case '/p/expired=d':
      return send(403, { 'content-type': 'text/plain' }, Buffer.from('expired'));
    case '/p/stale-token=d':
      return send(401, { 'content-type': 'text/plain' }, Buffer.from('unauthorized'));
    case '/p/declared-big=d': {
      entry.status = 200;
      res.writeHead(200, { 'content-length': 25 * MIB + 1 });
      // Sends one chunk and waits; the client is expected to leave.
      res.write(Buffer.alloc(64 * 1024, 1));
      entry.clientClosedEarly = false;
      res.on('close', () => {
        entry.clientClosedEarly = true;
      });
      return;
    }
    default:
      return send(404, {}, Buffer.from('no such fixture'));
  }
});
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

// ---- the wrapped transport -------------------------------------------------
const calls = [];
const transport = async (url, init) => {
  const target = new URL(String(url));
  const call = { url: target.href, method: init?.method, authorization: new Headers(init?.headers).get('authorization') };
  calls.push(call);
  if (target.origin === 'https://photospicker.googleapis.com') {
    call.note = 'canned listing page';
    return Response.json(LISTING);
  }
  if (target.origin !== MEDIA) {
    call.note = 'LEFT THE MEDIA HOST; refused by the probe';
    throw new Error(`probe: request to ${target.origin} never leaves this process`);
  }
  const to = target.pathname.startsWith('/p/unreachable') ? 9 : port;
  return nodeFetch(`http://127.0.0.1:${to}${target.pathname}${target.search}`, init);
};
const account = new OAuth2Client({ transporterOptions: { fetchImplementation: transport } });
account.setCredentials({ access_token: 'fake-access' });

// ---- the MCP server and client --------------------------------------------
const mcpServer = await createServer({ ...service, client: async () => account }, 'probe');
const mcp = new Client({ name: 'wire-probe', version: '0' });
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await mcpServer.connect(serverSide);
await mcp.connect(clientSide);

const dir = await mkdtemp(join(tmpdir(), 'prove-228-wire-'));
const report = { node: process.version, layer: 'MCP client -> createServer(dist/photos/service.js) -> handler -> google-auth-library -> node-fetch -> 127.0.0.1' };

const { tools } = await mcp.listTools();
const tool = tools.find((t) => t.name === 'download_media_item');
report.toolsList = {
  names: tools.map((t) => t.name),
  download_media_item: {
    description: tool.description,
    annotations: tool.annotations,
    _meta: tool._meta,
    inputSchema: {
      properties: Object.keys(tool.inputSchema.properties),
      required: tool.inputSchema.required,
      additionalProperties: tool.inputSchema.additionalProperties,
      mediaItemAdditionalProperties: tool.inputSchema.properties.mediaItem.additionalProperties,
    },
    outputSchema: { properties: Object.keys(tool.outputSchema.properties), required: tool.outputSchema.required },
  },
};

async function call(name, args) {
  const before = calls.length;
  const seen = served.length;
  // The round trip through JSON is what a serializing transport would deliver.
  const result = JSON.parse(JSON.stringify(await mcp.callTool({ name, arguments: args })));
  await new Promise((resolve) => setTimeout(resolve, 100));
  return {
    result,
    requests: calls.slice(before).map((c) => `${c.method} ${c.url} [${c.authorization}]${c.note ? ` (${c.note})` : ''}`),
    serverSaw: served.slice(seen).map((s) => {
      const line = `${s.status} ${s.path} [${s.authorization}]`;
      return s.clientClosedEarly === undefined ? line : `${line} clientClosedEarly=${s.clientClosedEarly}`;
    }),
  };
}

// 1. List through the wire, then hand each listed item to the download unchanged.
const listing = await call('list_picked_media_items', { sessionId: 'session-1' });
const [listedPhoto, listedClip] = listing.result.structuredContent.mediaItems;
report.listing = {
  isError: listing.result.isError ?? false,
  requests: listing.requests,
  listedPhoto,
  listedClip,
};

const rows = [];
const withBase = (name) => ({ ...listedPhoto, mediaFile: { ...listedPhoto.mediaFile, baseUrl: `${MEDIA}/p/${name}` } });
const savePath = join(dir, 'nested', 'plate.jpg');
const cases = [
  ['listed photo, as listed (=d)', { mediaItem: listedPhoto }, photo],
  ['listed photo, width 1200 and height 900', { mediaItem: listedPhoto, width: 1200, height: 900 }, scaled],
  ['listed READY video, as listed (=dv)', { mediaItem: listedClip }, clip],
  ['listed photo to savePath', { mediaItem: listedPhoto, savePath }, photo],
  ['redirect to another host', { mediaItem: withBase('away') }],
  ['expired base URL (HTTP 403)', { mediaItem: withBase('expired') }],
  ['declared size one byte over 25 MiB', { mediaItem: withBase('declared-big') }],
  ['401 with no refresh token', { mediaItem: withBase('stale-token') }],
  ['transport failure (nothing listening)', { mediaItem: withBase('unreachable') }],
  ['base URL on another host', { mediaItem: { ...listedPhoto, mediaFile: { ...listedPhoto.mediaFile, baseUrl: 'https://evil.example/p/secret-path' } } }],
  ['width without height', { mediaItem: listedPhoto, width: 1200 }],
  ['an item carrying a key the entity does not define', { mediaItem: { ...listedPhoto, futureField: 'x' } }],
  ['relative savePath', { mediaItem: listedPhoto, savePath: 'plate.jpg' }],
];
for (const [label, args, expected] of cases) {
  const { result, requests, serverSaw } = await call('download_media_item', args);
  const row = { case: label, isError: result.isError ?? false };
  const whole = JSON.stringify(result);
  if (result.isError) {
    row.text = result.content[0].text.replaceAll(dir, '<tmp>');
    row.hasStructuredContent = 'structuredContent' in result;
  } else {
    const structured = result.structuredContent;
    row.structuredContent = { id: structured.id, size: structured.size };
    row.textEqualsStructured = JSON.stringify(JSON.parse(result.content[0].text)) === JSON.stringify(structured);
    if (structured.data !== undefined) {
      row.structuredContent.dataSha256 = sha(Buffer.from(structured.data, 'base64url'));
      row.dataEqualsServedBytes = Buffer.from(structured.data, 'base64url').equals(expected);
    }
    if (structured.path !== undefined) {
      row.structuredContent.path = structured.path.replace(dir, '<tmp>');
      row.hasData = 'data' in structured;
      row.fileEqualsServedBytes = (await readFile(structured.path)).equals(expected);
    }
  }
  // The secret part of a base URL is its path; no result may carry one.
  row.resultCarriesAMediaPath = whole.includes('/p/');
  row.requests = requests;
  row.serverSaw = serverSaw;
  rows.push(row);
}
report.download_media_item = rows;
report.fixtures = { photoSha256: sha(photo), scaledSha256: sha(scaled), clipSha256: sha(clip) };

await mcp.close();
await rm(dir, { recursive: true, force: true });
await new Promise((resolve) => {
  server.closeAllConnections();
  server.close(resolve);
});
console.log(JSON.stringify(report, null, 2));
