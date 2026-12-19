// Wire-level capture for the four Chat membership tools.
//
// Serves the real Chat ServiceDefinition over MCP (in-memory transport), with
// the real generated @googleapis/chat client pointed at a loopback HTTP
// responder instead of Google. Records, per tool call: the MCP arguments, every
// HTTP request that reached the responder, and the MCP result.
//
// The responder is a scripted stand-in written for this capture. It shows what
// the client sends and how the tools project a response; it shows nothing about
// how Google itself answers.
//
// Run from the repository root:  bun run <this file, copied to the repository root> <output.json>
import { createServer } from 'node:http';
import { chat_v1 } from '@googleapis/chat';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { OAuth2Client } from 'google-auth-library';
import { service } from './src/chat/service.js';
import { server } from './src/lib/server.js';

type Row = chat_v1.Schema$Membership;
type Seen = { method: string; path: string; query: Record<string, string>; body?: unknown };

const SPACE = 'spaces/AAAA';
const human = (id: string, displayName: string, email: string, state: string, role: string): Row => ({
  name: `${SPACE}/members/${id}`,
  member: { name: `users/${id}`, displayName, email, type: 'HUMAN' },
  state,
  role,
});
let rows: Row[] = [
  human('101', 'Sam', 'sam@example.org', 'JOINED', 'ROLE_MANAGER'),
  human('102', 'Ada', 'ada@example.org', 'JOINED', 'ROLE_MEMBER'),
  { name: `${SPACE}/members/900`, member: { name: 'users/900', displayName: 'Helper', type: 'BOT' }, state: 'JOINED', role: 'ROLE_MEMBER' },
  human('103', 'Lin', 'lin@example.org', 'INVITED', 'ROLE_MEMBER'),
  { name: `${SPACE}/members/G1`, groupMember: { name: 'groups/G1' }, state: 'JOINED', role: 'ROLE_MEMBER' },
  human('104', 'Kit', 'kit@example.org', 'JOINED', 'ROLE_MEMBER'),
];
let nextId = 200;

const find = (segment: string) =>
  rows.find((r) => r.name === `${SPACE}/members/${segment}` || r.member?.email === segment);

function respond(seen: Seen): { status: number; body: unknown } {
  const notFound = { status: 404, body: { error: { code: 404, message: 'Membership not found.', status: 'NOT_FOUND' } } };
  const collection = seen.path === `/v1/${SPACE}/members`;
  const segment = seen.path.startsWith(`/v1/${SPACE}/members/`)
    ? decodeURIComponent(seen.path.slice(`/v1/${SPACE}/members/`.length))
    : undefined;
  if (collection && seen.method === 'GET') {
    const q = seen.query;
    let pool = rows.filter((r) => q.showInvited === 'true' || r.state === 'JOINED');
    pool = pool.filter((r) => q.showGroups === 'true' || !r.groupMember);
    if (q.filter === 'member.type = "BOT"') pool = pool.filter((r) => r.member?.type === 'BOT');
    const start = Number(q.pageToken ?? 0);
    const size = Number(q.pageSize ?? 100);
    const end = start + size;
    return {
      status: 200,
      body: { memberships: pool.slice(start, end), ...(end < pool.length ? { nextPageToken: String(end) } : {}) },
    };
  }
  if (collection && seen.method === 'POST') {
    const body = seen.body as Row;
    const email = body.member?.name?.replace(/^users\//, '') ?? '';
    const id = String(nextId++);
    const row = human(id, email.split('@')[0] ?? '', email, 'INVITED', 'ROLE_MEMBER');
    rows.push(row);
    return { status: 200, body: row };
  }
  const row = segment === undefined ? undefined : find(segment);
  if (!row) return notFound;
  if (seen.method === 'GET') return { status: 200, body: row };
  if (seen.method === 'PATCH') {
    if (seen.query.updateMask === 'role') row.role = (seen.body as Row).role;
    return { status: 200, body: row };
  }
  if (seen.method === 'DELETE') {
    rows = rows.filter((r) => r !== row);
    return { status: 200, body: row };
  }
  return notFound;
}

const requests: Seen[] = [];
const http = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => chunks.push(chunk));
  req.on('end', () => {
    const url = new URL(req.url ?? '', 'http://loopback');
    const raw = Buffer.concat(chunks).toString('utf8');
    const seen: Seen = {
      method: req.method ?? '',
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      ...(raw ? { body: JSON.parse(raw) } : {}),
    };
    requests.push(seen);
    const { status, body } = respond(seen);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
});

async function listen(): Promise<number> {
  for (let port = 44174; port < 44274; port++) {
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
const hosts = new Set<string>();
const chat = new chat_v1.Chat({
  auth,
  // Every request goes to the loopback responder, whatever host its URL names.
  fetchImplementation: (input: unknown, init: unknown) => {
    const url = new URL(String(input));
    hosts.add(url.host);
    return fetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, init as RequestInit);
  },
} as chat_v1.Options);

const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
await server({ ...service, client: async () => chat, transport: serverTransport });
const mcp = new Client({ name: 'wire-capture', version: '0' });
await mcp.connect(clientTransport);

const NAMES = ['list_memberships', 'add_membership', 'update_membership', 'remove_membership'];
const listed = await mcp.listTools();
const tools = listed.tools.filter((t) => NAMES.includes(t.name));

const transcript: unknown[] = [];
async function call(note: string, name: string, args: Record<string, unknown>) {
  const before = requests.length;
  const res = await mcp.callTool({ name, arguments: args });
  const content = res.content as { type: string; text: string }[];
  const entry = {
    note,
    tool: name,
    arguments: args,
    requests: requests.slice(before),
    result: res.isError ? { isError: true, text: content[0]?.text } : res.structuredContent,
  };
  transcript.push(entry);
  return entry;
}

async function listAll(note: string, args: Record<string, unknown>) {
  let pageToken: string | undefined;
  let page = 1;
  do {
    const entry = await call(`${note}, page ${page++}`, 'list_memberships', {
      ...args,
      ...(pageToken ? { pageToken } : {}),
    });
    pageToken = (entry.result as { nextPageToken?: string }).nextPageToken;
  } while (pageToken);
}

const conversationId = SPACE;
await listAll('list: defaults except pageSize 2, followed to the end', { conversationId, pageSize: 2 });
await listAll('list: JOINED_AND_INVITED with includeGroups, pageSize 3', {
  conversationId,
  pageSize: 3,
  membershipFilter: 'JOINED_AND_INVITED',
  includeGroups: true,
});
await call('list: pageSize 500 is capped', 'list_memberships', { conversationId, pageSize: 500 });
await call('list: a token this tool did not issue', 'list_memberships', { conversationId, pageToken: 'opaque' });
await call('list: unspecified filter value is not accepted', 'list_memberships', {
  conversationId,
  membershipFilter: 'MEMBERSHIP_FILTER_UNSPECIFIED',
});

await call('add: a person by email', 'add_membership', { conversationId, memberEmail: 'new@example.org' });
await call('add: a Google Group by email', 'add_membership', { conversationId, groupEmail: 'team@example.org' });
await call('add: both identities', 'add_membership', { conversationId, memberEmail: 'a@example.org', groupEmail: 'team@example.org' });
await call('add: neither identity', 'add_membership', { conversationId });
await call('add: email that would change the path', 'add_membership', { conversationId, memberEmail: 'a/b@example.org' });

await call('update: promote Ada to ASSISTANT_MANAGER', 'update_membership', { conversationId, memberEmail: 'ada@example.org', role: 'ASSISTANT_MANAGER' });
await call('update: demote Ada back to MEMBER', 'update_membership', { conversationId, memberEmail: 'ada@example.org', role: 'MEMBER' });
await call('update: someone who is not a member', 'update_membership', { conversationId, memberEmail: 'ghost@example.org', role: 'MANAGER' });
await call('update: unspecified role is not accepted', 'update_membership', { conversationId, memberEmail: 'ada@example.org', role: 'ROLE_UNSPECIFIED' });

await call('remove: Ada by email', 'remove_membership', { conversationId, memberEmail: 'ada@example.org' });
await call('remove: Lin by users/{user} name', 'remove_membership', { conversationId, memberId: 'users/103' });
await call('remove: Ada again (already gone)', 'remove_membership', { conversationId, memberEmail: 'ada@example.org' });
await call('remove: users/me', 'remove_membership', { conversationId, memberId: 'users/me' });
await call('remove: users/app', 'remove_membership', { conversationId, memberId: 'users/app' });
await call('remove: groups/{group}', 'remove_membership', { conversationId, memberId: 'groups/G1' });
await call('remove: both identities', 'remove_membership', { conversationId, memberEmail: 'sam@example.org', memberId: 'users/101' });
await call('remove: neither identity', 'remove_membership', { conversationId });

for (const [name, rest] of [
  ['list_memberships', {}],
  ['add_membership', { memberEmail: 'a@example.org' }],
  ['update_membership', { memberEmail: 'a@example.org', role: 'MEMBER' }],
  ['remove_membership', { memberEmail: 'a@example.org' }],
] as const) {
  await call('conversationId that is not exactly spaces/{space}', name, { conversationId: `${SPACE}/members/101`, ...rest });
}

await listAll('list: after the mutations, JOINED_AND_INVITED, pageSize 50', {
  conversationId,
  pageSize: 50,
  membershipFilter: 'JOINED_AND_INVITED',
});

await mcp.close();
await new Promise<void>((resolve) => http.close(() => resolve()));

const out = process.argv[2];
if (!out) throw new Error('usage: bun run <this file, copied to the repository root> <output.json>');
await Bun.write(
  out,
  `${JSON.stringify(
    {
      about:
        'MCP tools/list and tools/call for the Chat membership tools, served from src/chat/service.ts with the generated @googleapis/chat client sending to a scripted loopback responder. No request left the machine.',
      requestHostsNamedByTheClient: [...hosts],
      loopbackPort: port,
      toolsListTotal: listed.tools.length,
      tools,
      transcript,
    },
    null,
    2,
  )}\n`,
);
console.log(`tools listed: ${listed.tools.length}; membership tools: ${tools.length}; calls: ${transcript.length}; http requests: ${requests.length}`);
