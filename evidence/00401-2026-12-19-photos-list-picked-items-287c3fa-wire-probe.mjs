// Drive the built Photos server over MCP with Google's HTTP layer replaced by
// a recording stand-in, and print every JSON-RPC exchange that matters.
//
// Run from the repository root after `bun run build`:
//   bun wire-probe.mjs
//
// Photos has no published bin yet, so the server is built in-process from
// dist/photos/service.js with dist/lib/server.js createServer(), the function
// the stdio bin and the HTTP host both call, and is spoken to in raw JSON-RPC
// over the MCP SDK's in-memory transport. Credentials are a throwaway
// directory holding a fake client and a fake token (the fixture the CI Docker
// smoke test uses). No request leaves the process: globalThis.fetch is
// replaced, and the stand-in answers only photospicker.googleapis.com.
// Every Google reply below is SYNTHETIC; none was observed from Google.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = (file) => import(pathToFileURL(resolve(file)).href);
const { InMemoryTransport } = await load('node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js');
const { createServer } = await load('dist/lib/server.js');
const { service } = await load('dist/photos/service.js');

const dir = mkdtempSync(join(tmpdir(), 'wire-'));
mkdirSync(join(dir, 'tokens'));
writeFileSync(join(dir, 'client_secret.json'), '{"installed":{"client_id":"ci","client_secret":"ci"}}');
writeFileSync(join(dir, 'tokens', 'ci.json'), '{"refresh_token":"ci","access_token":"ci"}');
for (const key of ['GOOGLE_MCP_TOKEN', 'GOOGLE_MCP_CLIENT_SECRET', 'GOOGLE_MCP_ACCOUNT']) delete process.env[key];
process.env.GOOGLE_MCP_DIR = dir;

// The stand-in for Google. `replies` is the queue of synthetic answers.
const requests = [];
let replies = [];
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  requests.push({
    method: init?.method ?? 'GET',
    url,
    authorization: headers.get('authorization')?.replace(/ .*/, ' <fake token>') ?? null,
  });
  if (!url.startsWith('https://photospicker.googleapis.com/')) throw new Error(`refused: ${url}`);
  const next = replies.shift();
  if (!next) throw new Error('no synthetic reply queued');
  return Response.json(next.body, { status: next.status ?? 200 });
};

const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
const server = await createServer(service, 'ci');
await server.connect(serverSide);
const waiting = new Map();
clientSide.onmessage = (message) => waiting.get(message.id)?.(message);
await clientSide.start();
let nextId = 0;
const rpc = (method, params) =>
  new Promise((settle) => {
    const id = ++nextId;
    waiting.set(id, settle);
    clientSide.send({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
  });
const section = (title, value) => console.log(`\n##### ${title}\n${JSON.stringify(value, null, 2)}`);
const call = async (title, args, queued = []) => {
  requests.length = 0;
  replies = [...queued];
  const reply = await rpc('tools/call', { name: 'list_picked_media_items', arguments: args });
  section(title, {
    'tools/call arguments': args,
    'requests sent to Google': [...requests],
    result: {
      isError: reply.result.isError ?? false,
      ...(reply.result.structuredContent
        ? { structuredContent: reply.result.structuredContent }
        : { text: reply.result.content.map((part) => part.text).join('\n') }),
    },
  });
  return reply.result;
};

const init = await rpc('initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'wire-probe', version: '0' },
});
await clientSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
section('1. initialize: serverInfo and the served instructions', {
  serverInfo: init.result.serverInfo,
  instructions: init.result.instructions,
});

const { result: listed } = await rpc('tools/list');
section('2. tools/list: every tool name, then the full list_picked_media_items definition', {
  names: listed.tools.map((tool) => tool.name),
  list_picked_media_items: listed.tools.find((tool) => tool.name === 'list_picked_media_items'),
});

const plate = {
  id: 'plate-1',
  createTime: '2026-08-02T15:00:00Z',
  type: 'PHOTO',
  mediaFile: {
    baseUrl: 'https://lh3.googleusercontent.com/p/fixture',
    mimeType: 'image/jpeg',
    filename: 'plate.jpg',
    mediaFileMetadata: {
      width: 4032,
      height: 3024,
      cameraMake: 'Example',
      cameraModel: 'Phone',
      photoMetadata: { focalLength: 6.9, apertureFNumber: 1.8, isoEquivalent: 50, exposureTime: '0.008s' },
    },
  },
};
const scan = {
  id: 'scan-2',
  createTime: '2026-08-03T09:30:00.123456789Z',
  type: 'PHOTO',
  mediaFile: {
    baseUrl: 'https://lh3.googleusercontent.com/p/scan',
    mimeType: 'image/png',
    filename: 'scan.png',
    mediaFileMetadata: { width: 800, height: 600 },
  },
};
const clip = {
  id: 'clip-3',
  createTime: '2026-08-04T10:00:00.250Z',
  type: 'VIDEO',
  mediaFile: {
    baseUrl: 'https://lh3.googleusercontent.com/p/clip',
    mimeType: 'video/mp4',
    filename: 'clip.mp4',
    mediaFileMetadata: { width: 1920, height: 1080, videoMetadata: { fps: 29.97, processingStatus: 'READY' } },
  },
};

const first = await call('3a. page 1: two items and a token', { sessionId: 's/1', pageSize: 2 }, [
  { body: { mediaItems: [plate, scan], nextPageToken: 'p2' } },
]);
const second = await call(
  '3b. page 2: Google omits mediaItems but sends a token (an empty middle page)',
  { sessionId: 's/1', pageSize: 2, pageToken: first.structuredContent.nextPageToken },
  [{ body: { nextPageToken: 'p3' } }],
);
await call(
  '3c. page 3: the last item, no token',
  { sessionId: 's/1', pageSize: 2, pageToken: second.structuredContent.nextPageToken },
  [{ body: { mediaItems: [clip] } }],
);

await call(
  '4. no camera data, an unspecified type, an unknown type, an unknown processing status, and a field this server does not model',
  { sessionId: 's/1' },
  [
    {
      body: {
        mediaItems: [
          { id: 'bare-4', type: 'TYPE_UNSPECIFIED' },
          {
            ...clip,
            id: 'clip-5',
            type: 'HOLOGRAM',
            unknownField: true,
            mediaFile: { ...clip.mediaFile, mediaFileMetadata: { videoMetadata: { processingStatus: 'UNSPECIFIED' } } },
          },
        ],
      },
    },
  ],
);

await call(
  '5. a session that is not ready: Google answers 400 with status FAILED_PRECONDITION (envelope shape per google.rpc.Status; the message text is invented)',
  { sessionId: 's/1' },
  [
    {
      status: 400,
      body: {
        error: {
          code: 400,
          message: 'SYNTHETIC: the user has not finished picking media items.',
          status: 'FAILED_PRECONDITION',
        },
      },
    },
  ],
);

for (const [title, args] of [
  ['6a. a Library date filter is refused before any request', { sessionId: 's/1', filters: { dateFilter: { dates: [{ year: 2026 }] } } }],
  ['6b. a Library media-type filter is refused before any request', { sessionId: 's/1', filters: { mediaTypeFilter: { mediaTypes: ['PHOTO'] } } }],
  ['6c. an albumId is refused before any request', { sessionId: 's/1', albumId: 'a1' }],
  ['6d. a Library content-category filter is refused before any request', { sessionId: 's/1', filters: { contentFilter: { includedContentCategories: ['DOCUMENTS'] } } }],
  ['7a. pageSize 0 is refused locally', { sessionId: 's/1', pageSize: 0 }],
  ['7b. pageSize 101 is refused locally', { sessionId: 's/1', pageSize: 101 }],
  ['7c. a missing sessionId is refused locally', {}],
]) {
  await call(title, args);
}

await call(
  '8a. a createTime with a numeric offset in place of Z is accepted',
  { sessionId: 's/1' },
  [{ body: { mediaItems: [{ ...plate, createTime: '2026-08-02T10:00:00-05:00' }] } }],
);
await call(
  '8b. a createTime that is not RFC 3339 fails the whole page as invalid output',
  { sessionId: 's/1' },
  [{ body: { mediaItems: [plate, { ...scan, createTime: '2026-08-03 09:30:00' }] } }],
);
await call(
  '8c. an item with no id is listed with an empty id',
  { sessionId: 's/1' },
  [{ body: { mediaItems: [{ type: 'PHOTO' }] } }],
);

await server.close();
rmSync(dir, { recursive: true, force: true });
