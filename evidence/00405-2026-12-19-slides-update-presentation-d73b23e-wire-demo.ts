// Offline demonstration of the Slides `update_presentation` tool, end to end:
// a real MCP client talks to the suite's MCP server (src/lib/server.ts) built
// from the Slides service definition, whose Google client is the real
// @googleapis/slides client pointed at a loopback HTTP stub. Nothing leaves
// 127.0.0.1 and no account or token is read.
//
// To re-run: check out d73b23ec36bc7f7c4420e0817962e92f917db305, `bun install
// --frozen-lockfile`, save this file as .proof-162/wire-demo.ts under the
// repository root (untracked; the relative imports expect one folder of
// depth), then `bun run .proof-162/wire-demo.ts`. Exit 0 means every check held.
// Set EXPECT_REPLAY=1 to assert the opposite replay outcome (used only for the
// mutation run, where idempotentHint is flipped to true).
import { createServer as createHttpServer } from 'node:http';
import { slides_v1 } from '@googleapis/slides/build/v1.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { OAuth2Client } from 'google-auth-library';
import { createServer } from '../src/lib/server.js';
import { service } from '../src/slides/service.js';

type Seen = { method: string; path: string; body: string };
const seen: Seen[] = [];
let failures = 0;

function check(label: string, ok: boolean) {
  if (!ok) failures += 1;
  console.log(`  [${ok ? 'ok' : 'FAIL'}] ${label}`);
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// The loopback stand-in for slides.googleapis.com. The presentation ID picks
// the answer, so each scenario is visible in the request path.
const googleReplies = [{ createSlide: { objectId: 'slide-9' } }, {}, {}];
const http = createHttpServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const path = req.url ?? '';
    seen.push({ method: req.method ?? '', path, body: Buffer.concat(chunks).toString('utf8') });
    let status = 200;
    let body: unknown;
    if (req.method === 'GET') {
      body = { presentationId: 'deck', revisionId: 'rev-2' };
    } else if (path.includes('/deck-conflict:')) {
      status = 400;
      body = {
        error: {
          code: 400,
          message: 'The required revision ID (stale) does not match the latest revision.',
          status: 'FAILED_PRECONDITION',
        },
      };
    } else if (path.includes('/deck-unavailable:')) {
      status = 503;
      body = { error: { code: 503, message: 'The service is currently unavailable.' } };
    } else if (path.includes('/deck-noreplies:')) {
      body = { presentationId: 'deck-noreplies' };
    } else {
      body = {
        presentationId: 'deck',
        replies: googleReplies,
        writeControl: { requiredRevisionId: 'rev-2' },
        commentUpdateState: 'NO_UPDATES_REQUESTED',
      };
    }
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
});

async function listen(): Promise<number> {
  for (let port = 44162; port < 44262; port += 1) {
    const bound = await new Promise<boolean>((resolve) => {
      http.once('error', () => resolve(false));
      http.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (bound) return port;
  }
  throw new Error('no free port');
}

const port = await listen();
const auth = new OAuth2Client();
auth.setCredentials({ access_token: 'stub-token' });
const realClient = () =>
  new slides_v1.Slides({
    auth,
    fetchImplementation: (input: unknown, init?: RequestInit) => {
      const url = new URL(String(input));
      return fetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, init);
    },
  } as never);

async function connect(client: () => Promise<slides_v1.Slides>) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = await createServer({ ...service, client }, 'proof-account');
  await server.connect(serverTransport);
  const mcp = new Client({ name: 'proof-client', version: '0' });
  await mcp.connect(clientTransport);
  return mcp;
}
const text = (res: { content?: unknown }) => (res.content as [{ text: string }])[0].text;
const posts = () => seen.filter((r) => r.method === 'POST');

const requests = [
  { createSlide: { objectId: 'slide-9', insertionIndex: 1 } },
  { insertText: { objectId: 'title', text: 'Hello', insertionIndex: 0 } },
  { deleteObject: { objectId: 'old-shape' } },
];

console.log(`loopback stub for slides.googleapis.com on 127.0.0.1:${port}\n`);
const mcp = await connect(async () => realClient());

console.log('== 1. tools/list entry, as an MCP client receives it ==');
const listed = (await mcp.listTools()).tools.find((t) => t.name === 'update_presentation');
console.log(JSON.stringify(listed, null, 2));
const input = listed?.inputSchema as Record<string, unknown>;
check(
  'input: presentationId and requests required, writeControl optional',
  same(input['required'], ['presentationId', 'requests']) &&
    same(Object.keys(input['properties'] as object), [
      'presentationId',
      'requests',
      'writeControl',
    ]),
);
check('input: unknown top-level keys rejected', input['additionalProperties'] === false);
check(
  'output: replies only',
  same(Object.keys((listed?.outputSchema as { properties: object }).properties), ['replies']),
);
check(
  `annotations: readOnly false, destructive true, idempotent ${process.env['EXPECT_REPLAY'] === '1'}, openWorld true`,
  same(listed?.annotations, {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: process.env['EXPECT_REPLAY'] === '1',
    openWorldHint: true,
  }),
);
check(
  'source: the cited tool page',
  same(listed?._meta, {
    'com.simiancraft.google-mcp/source':
      'https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/update_presentation',
  }),
);

console.log('\n== 2. mixed batch (create, insert, delete) without writeControl ==');
let before = posts().length;
let res = await mcp.callTool({
  name: 'update_presentation',
  arguments: { presentationId: 'deck', requests },
});
let sent = posts().slice(before);
console.log('HTTP requests that reached the stub:');
for (const r of sent) console.log(`  ${r.method} ${r.path}\n  ${r.body}`);
console.log('tool result (structuredContent):', JSON.stringify(res.structuredContent));
check('exactly one HTTP request', sent.length === 1);
check('path is presentations.batchUpdate', sent[0]?.path === '/v1/presentations/deck:batchUpdate');
check(
  'body is { requests } in the order given; no writeControl key',
  sent[0]?.body === JSON.stringify({ requests }),
);
check(
  'replies returned in the order Google sent them; REST-only response fields dropped',
  same(res.structuredContent, { replies: googleReplies }),
);

console.log('\n== 3. the same batch with writeControl ==');
before = posts().length;
res = await mcp.callTool({
  name: 'update_presentation',
  arguments: {
    presentationId: 'deck',
    requests,
    writeControl: { requiredRevisionId: 'rev-1' },
  },
});
sent = posts().slice(before);
for (const r of sent) console.log(`  ${r.method} ${r.path}\n  ${r.body}`);
console.log('tool result (structuredContent):', JSON.stringify(res.structuredContent));
check('exactly one HTTP request', sent.length === 1);
check(
  'body is { requests, writeControl } with the caller revision',
  sent[0]?.body ===
    JSON.stringify({ requests, writeControl: { requiredRevisionId: 'rev-1' } }),
);
check('replies in order', same(res.structuredContent, { replies: googleReplies }));

console.log('\n== 4. Google omits replies ==');
res = await mcp.callTool({
  name: 'update_presentation',
  arguments: { presentationId: 'deck-noreplies', requests: [] },
});
console.log('tool result (structuredContent):', JSON.stringify(res.structuredContent));
check('empty reply list', same(res.structuredContent, { replies: [] }));

console.log('\n== 5. Google rejects the batch (400, stale required revision) ==');
before = posts().length;
res = await mcp.callTool({
  name: 'update_presentation',
  arguments: {
    presentationId: 'deck-conflict',
    requests,
    writeControl: { requiredRevisionId: 'stale' },
  },
});
sent = posts().slice(before);
console.log(`isError: ${res.isError}; text: ${text(res)}`);
check('the rejection reaches the caller as an error result', res.isError === true);
check('Google message carried through', text(res).includes('does not match the latest revision'));
check('exactly one HTTP request; the batch was not resent', sent.length === 1);

console.log('\n== 6. Google answers 503 ==');
before = posts().length;
res = await mcp.callTool({
  name: 'update_presentation',
  arguments: { presentationId: 'deck-unavailable', requests },
});
sent = posts().slice(before);
console.log(`isError: ${res.isError}; text: ${text(res)}`);
check('error result', res.isError === true);
check('exactly one HTTP request; neither the client nor the server resent the batch', sent.length === 1);

console.log('\n== 7. arguments outside the MCP contract never reach Google ==');
before = seen.length;
for (const args of [
  { requests },
  { presentationId: 'deck' },
  { presentationId: 'deck', requests: ['createSlide'] },
  { presentationId: 'deck', requests, includeReplies: true },
  { presentationId: 'deck', requests, writeControl: { targetRevisionId: 'rev-1' } },
]) {
  res = await mcp.callTool({ name: 'update_presentation', arguments: args });
  console.log(`  ${JSON.stringify(Object.keys(args))} -> isError ${res.isError}: ${text(res).split('\n').slice(0, 2).join(' ')}`);
  check('rejected', res.isError === true);
}
check('zero HTTP requests for the five invalid calls', seen.length === before);
await mcp.close();

console.log('\n== 8. stale credentials: is the operation replayed after the reload? ==');
const expectReplay = process.env['EXPECT_REPLAY'] === '1';
const invalidGrant = () =>
  Object.assign(new Error('invalid_grant'), { response: { data: { error: 'invalid_grant' } } });
const staleClient = {
  presentations: {
    get: async () => {
      throw invalidGrant();
    },
    batchUpdate: async () => {
      throw invalidGrant();
    },
  },
} as unknown as slides_v1.Slides;

async function staleRun(name: string, args: Record<string, unknown>) {
  let builds = 0;
  const client = await connect(async () => {
    builds += 1;
    return builds === 1 ? staleClient : realClient();
  });
  const start = seen.length;
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  const reached = seen.slice(start);
  console.log(`  ${name}: client builds ${builds}; HTTP requests after the reload ${reached.length}; isError ${Boolean(result.isError)}`);
  console.log(`    ${result.isError ? text(result) : JSON.stringify(result.structuredContent)}`);
  return { builds, reached, result };
}
const read = await staleRun('read_presentation', { presentationId: 'deck' });
check('read_presentation (read-only): credentials reloaded and the call replayed', read.builds === 2 && read.reached.length === 1 && !read.result.isError);
const write = await staleRun('update_presentation', { presentationId: 'deck', requests });
if (expectReplay) {
  check('MUTATED HINT: update_presentation replayed against the reloaded client', write.builds === 2 && write.reached.length === 1 && !write.result.isError);
} else {
  check('update_presentation: credentials reloaded, batch NOT replayed', write.builds === 2 && write.reached.length === 0);
  check('the error tells the caller to retry', write.result.isError === true && text(write.result).includes('now reloaded from disk; retry update_presentation'));
}

await new Promise<void>((resolve) => http.close(() => resolve()));
console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
