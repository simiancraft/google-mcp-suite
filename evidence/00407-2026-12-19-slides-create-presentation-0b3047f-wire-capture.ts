// Over-the-wire capture for the Slides server, with no Google account involved.
//
//   bun 00407-2026-12-19-slides-create-presentation-0b3047f-wire-capture.ts <absolute path to a google-mcp-suite checkout>
//
// It builds the checkout's Slides ServiceDefinition into an MCP server
// (createServer from src/lib/server.ts), connects an MCP SDK client to it over
// an in-memory transport, and swaps the Google client for a real
// @googleapis/slides client whose HTTP goes to a loopback stub on 127.0.0.1.
// So the output shows two wires: MCP (tools/list, tools/call) and the HTTP
// request that would have reached slides.googleapis.com.
import { createServer as createHttpServer } from 'node:http';
import { join } from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('usage: bun 00407-2026-12-19-slides-create-presentation-0b3047f-wire-capture.ts <checkout>');
const from = (p: string) => join(root, p);

const { Client } = await import(
  from('node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js')
);
const { InMemoryTransport } = await import(
  from('node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js')
);
const { OAuth2Client } = await import(from('node_modules/google-auth-library/build/src/index.js'));
const { slides_v1 } = await import(from('node_modules/@googleapis/slides/build/index.js'));
const { createServer } = await import(from('src/lib/server.ts'));
const { service } = await import(from('src/slides/service.ts'));

// The loopback stand-in for slides.googleapis.com. It answers presentations.create
// the way the reference page says Google does: a full Presentation whose ID is the
// caller's presentationId when one was sent, otherwise a generated one.
type Seen = { method: string; path: string; contentType: string | undefined; body: unknown };
const seen: Seen[] = [];
const stub = createHttpServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    const body = raw ? JSON.parse(raw) : undefined;
    seen.push({
      method: req.method ?? '',
      path: req.url ?? '',
      contentType: req.headers['content-type'],
      body,
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        presentationId: body?.presentationId ?? 'GENERATED-ID-1',
        title: body?.title,
        revisionId: 'rev-1',
        locale: 'en',
        pageSize: { width: { magnitude: 9144000, unit: 'EMU' } },
        slides: [{ objectId: 'p', pageElements: [] }],
        masters: [{ objectId: 'm' }],
        layouts: [{ objectId: 'l' }],
      }),
    );
  });
});
let port = 44164;
for (;;) {
  const bound = await new Promise<boolean>((resolve) => {
    stub.once('error', () => resolve(false));
    stub.listen(port, '127.0.0.1', () => resolve(true));
  });
  if (bound) break;
  port += 1;
}

const auth = new OAuth2Client();
auth.setCredentials({ access_token: 'stub-token' });
const google = new slides_v1.Slides({
  auth,
  fetchImplementation: (input: unknown, init: RequestInit) => {
    const url = new URL(String(input));
    return fetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, init);
  },
});

const mcpServer = await createServer({ ...service, client: async () => google }, 'proof');
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
await mcpServer.connect(serverTransport);
const mcp = new Client({ name: 'proof-client', version: '0' });
await mcp.connect(clientTransport);

const out = (label: string, value: unknown) =>
  console.log(`\n## ${label}\n${JSON.stringify(value, null, 2)}`);

const { tools } = await mcp.listTools();
out(
  'tools/list: names',
  tools.map((t: { name: string }) => t.name),
);
const listed = tools.find((t: { name: string }) => t.name === 'create_presentation');
out('tools/list: create_presentation (full definition)', listed ?? null);

if (listed) {
  const call = async (label: string, args: Record<string, unknown>) => {
    const before = seen.length;
    const result = await mcp.callTool({ name: 'create_presentation', arguments: args });
    out(`tools/call create_presentation ${JSON.stringify(args)}: ${label}`, {
      'HTTP requests the Google client sent': seen.slice(before),
      'MCP result': result,
    });
  };
  await call('title only', { title: 'Quarterly review' });
  await call('title and caller-chosen presentationId', {
    title: 'Deck',
    presentationId: 'chosen-id',
  });
  await call('a field the API ignores (rejected before any HTTP)', {
    title: 'Deck',
    slides: [{ objectId: 'p' }],
  });
  await call('missing title (rejected before any HTTP)', { presentationId: 'chosen-id' });
}

console.log(`\n## total HTTP requests received by the stub: ${seen.length}`);
await mcp.close();
await mcpServer.close();
await new Promise<void>((resolve) => stub.close(() => resolve()));
