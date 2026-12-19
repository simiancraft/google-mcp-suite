// Wire-level capture for the Slides read_slide_page_thumbnail tool.
//
// Serves the real Slides ServiceDefinition over MCP (in-memory transport), with
// the real generated @googleapis/slides client pointed at a loopback HTTP
// responder instead of Google. Records the tools/list entry for the tool and,
// per tool call: the MCP arguments, every HTTP request that reached the
// responder, and the MCP result.
//
// The responder is a scripted stand-in written for this capture. It shows what
// the client sends and how the tool projects a response; it shows nothing about
// how Google itself answers.
//
// Run from the repository root:  bun run <this file, copied to the repository root> <output.json>
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { slides_v1 } from '@googleapis/slides';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { OAuth2Client } from 'google-auth-library';
import { server } from './src/lib/server.js';
import { service } from './src/slides/service.js';

type Seen = { method: string; rawUrl: string; path: string; query: Record<string, string> };

// Scripted widths per requested size; 16:9 pages. Not Google's numbers beyond
// the widths its reference publishes for each enum value.
const WIDTHS: Record<string, number> = { LARGE: 1600, MEDIUM: 800, SMALL: 200, WIDTH2000_PX: 2000 };

function respond(seen: Seen): { status: number; body: unknown } {
  const match = /^\/v1\/presentations\/([^/]+)\/pages\/([^/]+)\/thumbnail$/.exec(seen.path);
  if (seen.method !== 'GET' || !match) {
    return { status: 404, body: { error: { code: 404, message: 'No such route.', status: 'NOT_FOUND' } } };
  }
  const presentationId = decodeURIComponent(match[1] ?? '');
  if (presentationId === 'missing') {
    return {
      status: 404,
      body: { error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' } },
    };
  }
  if (presentationId === 'sparse') return { status: 200, body: {} };
  const width = WIDTHS[seen.query['thumbnailProperties.thumbnailSize'] ?? ''] ?? 1600;
  return {
    status: 200,
    body: { width, height: Math.round((width * 9) / 16), contentUrl: `https://thumbnails.example.test/${width}.png` },
  };
}

const requests: Seen[] = [];
const http = createServer((req, res) => {
  const url = new URL(req.url ?? '', 'http://loopback');
  const seen: Seen = {
    method: req.method ?? '',
    rawUrl: req.url ?? '',
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
  };
  requests.push(seen);
  const { status, body } = respond(seen);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
});

async function listen(): Promise<number> {
  for (let port = 44163; port < 44263; port++) {
    const ok = await new Promise<boolean>((resolve) => {
      http.once('error', () => resolve(false));
      http.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (ok) return port;
  }
  throw new Error('no free port');
}

const port = await listen();
const auth = new OAuth2Client();
auth.setCredentials({ access_token: 'stub-token' });
const origins = new Set<string>();
const slides = new slides_v1.Slides({
  auth,
  // Every request goes to the loopback responder, whatever host its URL names.
  fetchImplementation: (input: unknown, init: unknown) => {
    const url = new URL(String(input));
    origins.add(url.origin);
    return fetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, init as RequestInit);
  },
} as slides_v1.Options);

const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
await server({ ...service, client: async () => slides, transport: serverTransport });
const mcp = new Client({ name: 'wire-capture', version: '0' });
await mcp.connect(clientTransport);

const NAME = 'read_slide_page_thumbnail';
const listed = await mcp.listTools();
const tool = listed.tools.find((t) => t.name === NAME);

const transcript: unknown[] = [];
async function call(note: string, args: Record<string, unknown>) {
  const before = requests.length;
  const res = await mcp.callTool({ name: NAME, arguments: args });
  const content = res.content as { type: string; text: string }[];
  transcript.push({
    note,
    arguments: args,
    requests: requests.slice(before),
    result: res.isError ? { isError: true, text: content[0]?.text } : res.structuredContent,
  });
}

const target = { presentationId: 'deck', pageId: 'slide-2' };

await call('thumbnailProperties omitted', target);
await call('thumbnailProperties supplied but empty', { ...target, thumbnailProperties: {} });
await call('both properties supplied', {
  ...target,
  thumbnailProperties: { mimeType: 'PNG', thumbnailSize: 'WIDTH2000_PX' },
});
await call('only mimeType supplied', { ...target, thumbnailProperties: { mimeType: 'PNG' } });
for (const thumbnailSize of ['LARGE', 'MEDIUM', 'SMALL', 'WIDTH2000_PX']) {
  await call(`only thumbnailSize supplied: ${thumbnailSize}`, { ...target, thumbnailProperties: { thumbnailSize } });
}

await call('thumbnailSize outside the published enum', { ...target, thumbnailProperties: { thumbnailSize: 'HUGE' } });
await call('thumbnailSize THUMBNAIL_SIZE_UNSPECIFIED (published, not exposed)', {
  ...target,
  thumbnailProperties: { thumbnailSize: 'THUMBNAIL_SIZE_UNSPECIFIED' },
});
await call('mimeType outside the published enum', { ...target, thumbnailProperties: { mimeType: 'JPEG' } });
await call('mimeType MIME_TYPE_UNSPECIFIED (published, not exposed)', {
  ...target,
  thumbnailProperties: { mimeType: 'MIME_TYPE_UNSPECIFIED' },
});
await call('unknown top-level key', { ...target, size: 'LARGE' });
await call('unknown key inside thumbnailProperties', { ...target, thumbnailProperties: { size: 'LARGE' } });
await call('REST name pageObjectId in place of pageId', { presentationId: 'deck', pageObjectId: 'slide-2' });
await call('pageId missing', { presentationId: 'deck' });
await call('presentationId missing', { pageId: 'slide-2' });

await call('response with no fields', { presentationId: 'sparse', pageId: 'slide-2' });
await call('upstream 404', { presentationId: 'missing', pageId: 'slide-2' });
await call('identifiers carrying URL syntax', {
  presentationId: 'deck',
  pageId: 'a/b?thumbnailProperties.thumbnailSize=SMALL&x=1#frag',
});

await mcp.close();
await new Promise<void>((resolve) => http.close(() => resolve()));

const out = process.argv[2];
if (!out) throw new Error('usage: bun run <this file> <output.json>');
writeFileSync(
  out,
  `${JSON.stringify(
    {
      capturedAt: execSync('git rev-parse HEAD').toString().trim(),
      note: 'Requests were answered by a scripted loopback responder, not by Google.',
      originsTheClientAddressed: [...origins],
      toolsListEntry: tool,
      toolNamesListed: listed.tools.map((t) => t.name),
      calls: transcript,
    },
    null,
    2,
  )}\n`,
);
console.log(`wrote ${out}: ${transcript.length} calls, ${requests.length} HTTP requests`);
