/**
 * Wire probe for create_conversation.
 *
 * Drives the tool end to end without any Google account or real credential:
 *
 *   MCP client --(tools/list, tools/call over the SDK's in-memory transport)-->
 *   the suite's own createServer(service), with the Chat definition unmodified,
 *   so the client is the one service.client builds from stored credentials -->
 *   the real @googleapis/chat generated client and the real OAuth client -->
 *   a loopback HTTP server standing in for chat.googleapis.com,
 *   gmail.googleapis.com, and oauth2.googleapis.com.
 *
 * The credentials are fakes written to a temporary directory that
 * GOOGLE_MCP_DIR points at. The process's fetch is wrapped: a request to one
 * of the three hosts above is sent to the loopback stand-in instead, and a
 * request to any other host is refused and counted, so nothing leaves the
 * machine.
 *
 * It prints, per case, the account the stand-in reports, the arguments sent,
 * every HTTP request put on the wire (host, method, decoded path, decoded
 * query with repeated keys kept as lists, and the JSON body), and the MCP
 * result. Every expectation is asserted; any mismatch exits non-zero.
 *
 * Run from the repository root at the commit under proof:
 *   bun run proof/wire-probe.ts [tool-definition-output.json]
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { service } from '../src/chat/service.js';
import { createServer } from '../src/lib/server.js';

type Query = Record<string, string | string[]>;
type Wire = { host: string; method: string; path: string; query: Query; body?: unknown };

const CHAT = 'chat.googleapis.com';
const GMAIL = 'gmail.googleapis.com';
const OAUTH = 'oauth2.googleapis.com';

const user = (email: string) => `users/${email}`;
const SAM = user('sam@example.org');
const KIM = user('kim@example.org');
const groupChat = (id: string, people: number | undefined, spaceHistoryState?: string) => ({
  name: `spaces/${id}`,
  spaceType: 'GROUP_CHAT',
  lastActiveTime: '2026-12-01T10:00:00Z',
  ...(spaceHistoryState ? { spaceHistoryState } : {}),
  ...(people === undefined ? {} : { membershipCount: { joinedDirectHumanUserCount: people } }),
});
const fail = (status: number, code: string, message: string) => ({
  status,
  body: { error: { code: status, message, status: code } },
});

/** Group chat lookups, keyed by the third person asked for alongside sam and kim (or 'pair' for sam and kim alone). */
const GROUP_PAGES: Record<string, Record<string, unknown>> = {
  // Sam and kim alone: one chat holding exactly the three people (caller, sam, kim), history on.
  pair: { '': { spaces: [groupChat('G-EXACT', 3, 'HISTORY_ON')] } },
  // First page holds only a chat that is missing a blocked person; the exact one is on page two, and a third page exists.
  'paged@example.org': {
    '': { spaces: [groupChat('G-SUBSET', 3, 'HISTORY_ON')], nextPageToken: 'page-2' },
    'page-2': { spaces: [groupChat('G-PAGE2', 4, 'HISTORY_OFF')], nextPageToken: 'page-3' },
    'page-3': { spaces: [groupChat('G-NEVER', 4)] },
  },
  // Every page holds only chats missing people, or nothing: a miss.
  'miss@example.org': {
    '': { spaces: [groupChat('G-SUBSET-A', 3, 'HISTORY_OFF')], nextPageToken: 'page-2' },
    'page-2': { spaces: [groupChat('G-SUBSET-B', 2)], nextPageToken: 'page-3' },
    'page-3': {},
  },
  // A chat with no member count cannot be judged.
  'nocount@example.org': { '': { spaces: [groupChat('G-NOCOUNT', undefined)] } },
  // An exact chat that reports no history state at all.
  'nostate@example.org': { '': { spaces: [groupChat('G-NOSTATE', 4)] } },
};

/** What spaces.setup answers for a direct message, by peer: the name and the history state it reports (undefined for none). */
const DM_SETUP: Record<string, { id: string; state?: string }> = {
  // Setup returns the direct message that already exists with sam.
  'sam@example.org': { id: 'DM-EXISTING', state: 'HISTORY_ON' },
  // No direct message exists with these people; setup makes one that reports the named state.
  'new-on@example.org': { id: 'DM-NEW-ON', state: 'HISTORY_ON' },
  'new-off@example.org': { id: 'DM-NEW-OFF', state: 'HISTORY_OFF' },
  'new-none@example.org': { id: 'DM-NEW-NONE' },
  'new-unspec@example.org': { id: 'DM-NEW-UNSPEC', state: 'HISTORY_STATE_UNSPECIFIED' },
  // The lookup misses, and by the time setup runs somebody else has made the direct message.
  'raced@example.org': { id: 'DM-RACED', state: 'HISTORY_ON' },
};

/** What Gmail's users.getProfile answers; each case sets it before its call. */
let profile: { status: number; body: unknown } = { status: 200, body: {} };
const account = (emailAddress: string) => {
  profile = { status: 200, body: { emailAddress, messagesTotal: 1, threadsTotal: 1, historyId: '1' } };
};

/** What the stand-in answers. Any host, path, verb, or parameter the plan does not name is refused, so a wrong request fails loudly. */
function answer({ host, method, path: route, query, body }: Wire): { status: number; body: unknown } {
  if (host === OAUTH) {
    // The only refresh in this run is the expired token of the stale account, and Google refuses it.
    return { status: 400, body: { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' } };
  }
  if (host === GMAIL) {
    if (method === 'GET' && route === '/gmail/v1/users/me/profile') return profile;
    return fail(501, 'UNIMPLEMENTED', `no stand-in for ${method} ${host}${route}`);
  }
  if (host !== CHAT) return fail(501, 'UNIMPLEMENTED', `no stand-in for host ${host}`);
  if (method === 'GET' && route === '/v1/spaces:findDirectMessage') {
    const dm = (spaceHistoryState?: string) => ({
      status: 200,
      body: {
        name: 'spaces/DM-EXISTING',
        spaceType: 'DIRECT_MESSAGE',
        singleUserBotDm: false,
        lastActiveTime: '2026-12-03T08:00:00Z',
        ...(spaceHistoryState ? { spaceHistoryState } : {}),
      },
    });
    if (query.name === SAM) return dm('HISTORY_ON');
    if (query.name === user('off@example.org')) return dm('HISTORY_OFF');
    if (query.name === user('samlee@gmail.com')) return dm('HISTORY_OFF');
    if (query.name === user('nostate@example.org')) return dm();
    if (query.name === user('denied@example.org')) {
      return fail(403, 'PERMISSION_DENIED', 'Permission denied (stand-in).');
    }
    return fail(404, 'NOT_FOUND', 'Direct message not found (stand-in).');
  }
  if (method === 'GET' && route === '/v1/spaces:findGroupChats') {
    const users = ([] as string[]).concat(query.users ?? []);
    if (query.spaceView !== 'SPACE_VIEW_EXPANDED' || query.pageSize !== '30' || users.length < 2) {
      return fail(400, 'INVALID_ARGUMENT', 'unexpected findGroupChats request');
    }
    if (users.includes(user('denied@example.org'))) {
      return fail(403, 'PERMISSION_DENIED', 'Membership scope missing (stand-in).');
    }
    const third = users.find((name) => name !== SAM && name !== KIM);
    const pages = GROUP_PAGES[third ? third.slice('users/'.length) : 'pair'];
    const page = pages?.[typeof query.pageToken === 'string' ? query.pageToken : ''];
    // Anyone else (the 20-member case) has no group chat yet.
    return { status: 200, body: page ?? {} };
  }
  if (method === 'POST' && route === '/v1/spaces:setup') {
    const { space, memberships } = body as {
      space: { spaceType: string; displayName?: string };
      memberships?: { member: { name: string } }[];
    };
    if (space.displayName === 'Taken') return fail(409, 'ALREADY_EXISTS', 'ALREADY_EXISTS (stand-in).');
    if (space.displayName === 'Flaky') return fail(503, 'UNAVAILABLE', 'Backend unavailable (stand-in).');
    if (space.spaceType === 'SPACE') {
      const id = { 'Policy locked': 'POLICY', 'Patch flaky': 'PATCHFLAKY' }[space.displayName ?? ''] ?? 'NEW';
      return {
        status: 200,
        body: {
          name: `spaces/${id}`,
          spaceType: 'SPACE',
          displayName: space.displayName,
          lastActiveTime: '2026-12-19T16:00:00Z',
          // Fields the Conversation contract does not publish.
          createTime: '2026-12-19T16:00:00Z',
          spaceHistoryState: 'HISTORY_ON',
          externalUserAllowed: true,
        },
      };
    }
    if (space.spaceType === 'DIRECT_MESSAGE') {
      const peer = memberships?.[0]?.member.name.slice('users/'.length) ?? '';
      const { id, state } = DM_SETUP[peer] ?? { id: 'DM-NEW' };
      return {
        status: 200,
        body: {
          name: `spaces/${id}`,
          spaceType: 'DIRECT_MESSAGE',
          singleUserBotDm: false,
          lastActiveTime: '2026-12-03T08:00:00Z',
          ...(state ? { spaceHistoryState: state } : {}),
        },
      };
    }
    if (space.spaceType === 'GROUP_CHAT') {
      return {
        status: 200,
        body: { name: 'spaces/G-NEW', spaceType: 'GROUP_CHAT', spaceHistoryState: 'HISTORY_ON' },
      };
    }
    return fail(400, 'INVALID_ARGUMENT', 'unexpected setup body');
  }
  const patched = /^\/v1\/(spaces\/[^/:]+)$/.exec(route);
  if (method === 'PATCH' && patched) {
    if (patched[1] === 'spaces/POLICY') {
      return fail(403, 'PERMISSION_DENIED', 'History is fixed by the organization (stand-in).');
    }
    if (patched[1] === 'spaces/PATCHFLAKY') {
      return fail(503, 'UNAVAILABLE', 'Backend unavailable (stand-in).');
    }
    return { status: 200, body: { name: patched[1], spaceHistoryState: (body as { spaceHistoryState: string }).spaceHistoryState } };
  }
  return fail(501, 'UNIMPLEMENTED', `no stand-in for ${method} ${route}`);
}

const wire: Wire[] = [];
/** The Authorization header of each request, in the order of `wire`; kept apart so it is never printed. */
const bearers: (string | undefined)[] = [];
const http = createHttpServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => chunks.push(chunk));
  req.on('end', () => {
    const url = new URL(req.url ?? '/', 'http://stand-in');
    const query: Query = {};
    for (const key of new Set(url.searchParams.keys())) {
      const values = url.searchParams.getAll(key);
      query[key] = values.length === 1 ? (values[0] as string) : values;
    }
    const text = Buffer.concat(chunks).toString('utf8');
    const host = String(req.headers['x-stand-in-for'] ?? '(none)');
    const request: Wire = {
      host,
      method: req.method ?? '',
      path: decodeURIComponent(url.pathname),
      query,
      // The token request is a form carrying the fake client secret and refresh token; only its field names are kept.
      ...(text ? { body: host === OAUTH ? { form: [...new URLSearchParams(text).keys()].sort() } : JSON.parse(text) } : {}),
    };
    wire.push(request);
    bearers.push(req.headers.authorization);
    const { status, body } = answer(request);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
});

/** Bind 44419, or the next free port above it. */
async function listen(): Promise<number> {
  for (let port = 44419; port < 44439; port += 1) {
    const bound = await new Promise<boolean>((resolve) => {
      http.once('error', () => resolve(false));
      http.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (bound) return port;
  }
  throw new Error('no free port');
}

const failures: string[] = [];
/** JSON with object keys sorted, so two requests compare by content and not by the order the client wrote them. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b)))
      : inner,
  );
}
function check(label: string, actual: unknown, expected: unknown) {
  const a = canonical(actual);
  const e = canonical(expected);
  if (a === e) {
    console.log(`  ok   ${label}`);
  } else {
    failures.push(label);
    console.log(`  FAIL ${label}\n       expected ${e}\n       actual   ${a}`);
  }
}

const port = await listen();

// Every outbound request of this process goes through here. The three Google hosts are answered on loopback; any other host is refused.
const refusedHosts: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.protocol !== 'https:' || ![CHAT, GMAIL, OAUTH].includes(url.host)) {
    refusedHosts.push(url.host);
    throw new Error(`the probe refuses a request to ${url.host}`);
  }
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set('x-stand-in-for', url.host);
  return realFetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, { ...init, headers });
}) as typeof fetch;

// Fake stored credentials in a throwaway directory. The real ~/.google-mcp is never read.
for (const key of ['GOOGLE_MCP_DIR', 'GOOGLE_MCP_TOKEN', 'GOOGLE_MCP_CLIENT_SECRET', 'GOOGLE_MCP_ACCOUNT']) {
  delete process.env[key];
}
const credentials = mkdtempSync(path.join(os.tmpdir(), 'google-mcp-probe-419-'));
process.env['GOOGLE_MCP_DIR'] = credentials;
writeFileSync(
  path.join(credentials, 'client_secret.json'),
  JSON.stringify({ installed: { client_id: 'fake-id', client_secret: 'fake-secret' } }),
);
mkdirSync(path.join(credentials, 'tokens'));
const DAY = 24 * 60 * 60 * 1000;
// A token that is still valid, so the OAuth client sends it as is and never refreshes.
writeFileSync(
  path.join(credentials, 'tokens', 'proof-account.json'),
  JSON.stringify({ refresh_token: 'fake-refresh', access_token: 'fake-access', expiry_date: Date.now() + 365 * DAY }),
);
// A token that expired yesterday, so the OAuth client refreshes before its first request.
writeFileSync(
  path.join(credentials, 'tokens', 'stale-account.json'),
  JSON.stringify({ refresh_token: 'fake-refresh', access_token: 'fake-expired', expiry_date: Date.now() - DAY }),
);

async function connect(label: string) {
  const mcp = await createServer(service, label);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await mcp.connect(serverSide);
  const client = new Client({ name: 'wire-probe', version: '0' });
  await client.connect(clientSide);
  return { mcp, client };
}
const { mcp, client } = await connect('proof-account');

const head = Bun.spawnSync(['git', 'rev-parse', 'HEAD']).stdout.toString().trim();
console.log(`# head: ${head}`);
console.log(`# stand-in for ${CHAT}, ${GMAIL}, and ${OAUTH} on 127.0.0.1:${port}`);
console.log('# the Chat definition is served unmodified; its client is built by service.client from fake credentials in a temporary directory');
console.log('# no Google host is contacted and no real credential is loaded\n');

// ---- tools/list -------------------------------------------------------------
const { tools } = await client.listTools();
const definition = tools.find((tool) => tool.name === 'create_conversation');
console.log('## tools/list');
check('create_conversation is served', definition !== undefined, true);
check('tool count served by the Chat definition', tools.length, 14);
check('all four hints false', definition?.annotations, {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
});
check('input wire names, in the hosted order', Object.keys(definition?.inputSchema.properties ?? {}), [
  'displayName',
  'members',
  'description',
  'externalUserAllowed',
  'historyOn',
]);
check('no request was made to list the tools', wire.length, 0);
const definitionPath = process.argv[2];
if (definitionPath) {
  writeFileSync(definitionPath, `${JSON.stringify(definition, null, 2)}\n`);
  console.log(`  wrote the served definition to ${definitionPath.split('/').pop()}`);
}

// ---- tools/call -------------------------------------------------------------
type Outcome = { isError: boolean; structured: unknown; text: string; requests: Wire[] };
const everyRequest: Wire[] = [];
const everyBearer: (string | undefined)[] = [];
const everyCall: { title: string; requests: Wire[]; account: string | undefined }[] = [];
let reported = '';
async function call(
  title: string,
  args: Record<string, unknown>,
  show: Record<string, unknown> = args,
  through = client,
): Promise<Outcome> {
  wire.length = 0;
  bearers.length = 0;
  const result = await through.callTool({ name: 'create_conversation', arguments: args });
  const requests = [...wire];
  everyRequest.push(...requests);
  everyBearer.push(...bearers);
  everyCall.push({
    title,
    requests,
    account: profile.status === 200 ? (profile.body as { emailAddress?: string }).emailAddress : undefined,
  });
  const content = result.content as { type: string; text: string }[];
  const outcome = {
    isError: result.isError === true,
    structured: result.structuredContent,
    text: content[0]?.text ?? '',
    requests,
  };
  console.log(`\n## ${title}`);
  const now = profile.status === 200 ? canonical((profile.body as { emailAddress?: string }).emailAddress ?? null) : `HTTP ${profile.status}`;
  if (now !== reported) console.log(`  account reported by the Gmail stand-in: ${now}`);
  reported = now;
  console.log(`  arguments: ${JSON.stringify(show)}`);
  if (requests.length === 0) console.log('  http: (no request)');
  for (const request of requests) {
    const body = request.body === undefined ? '' : ` body ${canonical(request.body)}`;
    console.log(`  http: ${request.method} ${request.host}${request.path} ${canonical(request.query)}${body}`);
  }
  console.log(
    outcome.isError ? `  error: ${outcome.text}` : `  result: ${JSON.stringify(outcome.structured)}`,
  );
  return outcome;
}
const human = (name: string) => ({ member: { name, type: 'HUMAN' } });
/** The account read: Gmail's users.getProfile, which every call with valid options makes first. */
const READ: Wire = { host: GMAIL, method: 'GET', path: '/gmail/v1/users/me/profile', query: {} };
const setup = (body: unknown): Wire => ({ host: CHAT, method: 'POST', path: '/v1/spaces:setup', query: {}, body });
const findDm = (name: string): Wire => ({ host: CHAT, method: 'GET', path: '/v1/spaces:findDirectMessage', query: { name } });
const findGroups = (users: string[], pageToken?: string): Wire => ({
  host: CHAT,
  method: 'GET',
  path: '/v1/spaces:findGroupChats',
  query: { users, spaceView: 'SPACE_VIEW_EXPANDED', pageSize: '30', ...(pageToken ? { pageToken } : {}) },
});
const patch = (name: string, spaceHistoryState: string): Wire => ({
  host: CHAT,
  method: 'PATCH',
  path: `/v1/${name}`,
  query: { updateMask: 'space_history_state' },
  body: { spaceHistoryState },
});
const DM_BODY = (name: string) => ({
  space: { spaceType: 'DIRECT_MESSAGE', singleUserBotDm: false },
  memberships: [human(name)],
});
const chatOnly = (requests: Wire[]) => requests.filter((request) => request.host === CHAT);
const id = (outcome: Outcome) => (outcome.structured as { conversationId?: string } | undefined)?.conversationId;

// A Workspace account. Gmail reports the address in mixed case; nothing in the arguments names it yet.
account('Me@Example.org');

// Named spaces ----------------------------------------------------------------
let out = await call('named space with description, external access, and members named twice in mixed case', {
  displayName: 'Launch',
  description: 'Q4 plans',
  externalUserAllowed: true,
  members: ['sam@example.org', 'Kim@Example.org', 'SAM@example.org'],
});
check('the account read, then one spaces.setup and no lookup; members unique and lowercased as users/{email} HUMAN', out.requests, [
  READ,
  setup({
    space: {
      spaceType: 'SPACE',
      displayName: 'Launch',
      spaceDetails: { description: 'Q4 plans' },
      externalUserAllowed: true,
    },
    memberships: [human(SAM), human(KIM)],
  }),
]);
check('projection under the hosted names; createTime, history, and external access not leaked', out.structured, {
  conversationId: 'spaces/NEW',
  displayName: 'Launch',
  conversationType: 'NAMED_SPACE',
  lastActiveTimestamp: '2026-12-19T16:00:00Z',
});

out = await call('named space with an empty description and externalUserAllowed false', {
  displayName: 'Launch',
  description: '',
  externalUserAllowed: false,
});
check('accepted; externalUserAllowed, spaceDetails, and memberships are all absent from the body', out.requests, [
  READ,
  setup({ space: { spaceType: 'SPACE', displayName: 'Launch' } }),
]);

out = await call('the same named space asked for again', { displayName: 'Launch', externalUserAllowed: false });
check('a second spaces.setup and still no lookup (a named space is always new)', out.requests, [
  READ,
  setup({ space: { spaceType: 'SPACE', displayName: 'Launch' } }),
]);

for (const [historyOn, state] of [
  [true, 'HISTORY_ON'],
  [false, 'HISTORY_OFF'],
] as const) {
  out = await call(`named space with historyOn ${historyOn}`, { displayName: 'Launch', historyOn });
  check(`setup, then one PATCH whose mask is space_history_state and whose body is only ${state}`, out.requests, [
    READ,
    setup({ space: { spaceType: 'SPACE', displayName: 'Launch' } }),
    patch('spaces/NEW', state),
  ]);
  check('the conversation setup returned', id(out), 'spaces/NEW');
}

out = await call('named space at the limits: 128-character name, 4096-character description, 20 members', {
  displayName: 'n'.repeat(128),
  description: 'd'.repeat(4096),
  members: Array.from({ length: 20 }, (_, i) => `p${i}@example.org`),
}, { displayName: "'n' x 128", description: "'d' x 4096", members: 'p0..p19@example.org' });
check('accepted: the account read and one setup', out.requests.map((request) => request.path), [READ.path, '/v1/spaces:setup']);
check('20 memberships sent', (out.requests[1]?.body as { memberships: unknown[] }).memberships.length, 20);
check('not an error', out.isError, false);

// Direct messages -------------------------------------------------------------
out = await call('direct message without historyOn', { members: ['Sam@Example.org'] });
check('one spaces.setup and no lookup; singleUserBotDm false', out.requests, [READ, setup(DM_BODY(SAM))]);
check('the direct message setup returned (an existing one, here)', out.structured, {
  conversationId: 'spaces/DM-EXISTING',
  conversationType: 'DIRECT_MESSAGE',
  lastActiveTimestamp: '2026-12-03T08:00:00Z',
});

out = await call('direct message with historyOn true; the lookup finds one that reports HISTORY_ON', {
  members: ['sam@example.org'],
  historyOn: true,
});
check('one spaces.findDirectMessage and nothing written', out.requests, [READ, findDm(SAM)]);
check('the existing direct message is returned', id(out), 'spaces/DM-EXISTING');

out = await call('direct message with historyOn false; the lookup finds one that reports HISTORY_ON', {
  members: ['sam@example.org'],
  historyOn: false,
});
check('one lookup, no setup, no patch', out.requests, [READ, findDm(SAM)]);
check('an error', out.isError, true);
check(
  'FAILED_PRECONDITION naming the conversation and both states',
  out.text.includes(
    'FAILED_PRECONDITION: the existing conversation spaces/DM-EXISTING reports HISTORY_ON, not the requested HISTORY_OFF.',
  ),
  true,
);

out = await call('direct message with historyOn true; the lookup finds one that reports HISTORY_OFF', {
  members: ['off@example.org'],
  historyOn: true,
});
check('one lookup, no setup, no patch', out.requests, [READ, findDm(user('off@example.org'))]);
check('FAILED_PRECONDITION', out.isError && out.text.includes('FAILED_PRECONDITION'), true);

out = await call('direct message with historyOn true; the lookup finds one that reports no history state', {
  members: ['nostate@example.org'],
  historyOn: true,
});
check('one lookup, no setup, no patch', out.requests, [READ, findDm(user('nostate@example.org'))]);
check(
  'FAILED_PRECONDITION, since it cannot be shown to match',
  out.isError && out.text.includes('reports no message history state, not the requested HISTORY_ON'),
  true,
);

// The lookup misses (the real client raises HTTP 404) and spaces.setup answers with a direct message.
// Whatever that reply reports, the direct message is never written.
for (const [peer, replies] of [
  ['new-on@example.org', 'HISTORY_ON'],
  ['new-off@example.org', 'HISTORY_OFF'],
  ['new-none@example.org', undefined],
  ['new-unspec@example.org', 'HISTORY_STATE_UNSPECIFIED'],
] as const) {
  for (const [historyOn, asked] of [
    [true, 'HISTORY_ON'],
    [false, 'HISTORY_OFF'],
  ] as const) {
    const name = `spaces/${DM_SETUP[peer]?.id}`;
    out = await call(
      `direct message with historyOn ${historyOn}; the lookup misses and setup returns one that reports ${replies ?? 'no history state'}`,
      { members: [peer], historyOn },
    );
    check('the account read, the lookup (HTTP 404), one setup, and no PATCH', out.requests, [
      READ,
      findDm(user(peer)),
      setup(DM_BODY(user(peer))),
    ]);
    if (replies === asked) {
      check('not an error', out.isError, false);
      check('the direct message setup returned, as it already reports the state asked for', id(out), name);
    } else {
      check('an error', out.isError, true);
      check(
        'FAILED_PRECONDITION naming the direct message and both states, and saying it exists',
        out.text.includes(
          `FAILED_PRECONDITION: the direct message ${name} reports ${replies ?? 'no message history state'}, not the requested ${asked}. Google does not say whether a direct message it sets up is new, so this one was not changed. It exists; do not create it again, and omit historyOn to use it as it is.`,
        ),
        true,
      );
    }
  }
}

out = await call('direct message with historyOn false; the lookup misses, and setup returns one somebody made in between, reporting HISTORY_ON', {
  members: ['raced@example.org'],
  historyOn: false,
});
check('the lookup (HTTP 404), one setup, and no PATCH on the conversation the call did not make', out.requests, [
  READ,
  findDm(user('raced@example.org')),
  setup(DM_BODY(user('raced@example.org'))),
]);
check(
  'FAILED_PRECONDITION naming it',
  out.isError && out.text.includes('FAILED_PRECONDITION: the direct message spaces/DM-RACED reports HISTORY_ON, not the requested HISTORY_OFF.'),
  true,
);

out = await call('direct message with historyOn true; the lookup is refused with HTTP 403', {
  members: ['denied@example.org'],
  historyOn: true,
});
check('exactly one Chat request; nothing created', out.requests, [READ, findDm(user('denied@example.org'))]);
check("an error carrying Google's message", out.isError && out.text.includes('Permission denied (stand-in).'), true);

// Group chats -----------------------------------------------------------------
out = await call('group chat; a chat with exactly these people exists', {
  members: ['sam@example.org', 'KIM@example.org', 'sam@example.org'],
});
check('one spaces.findGroupChats: users repeated, expanded view, page size 30; nothing written', out.requests, [
  READ,
  findGroups([SAM, KIM]),
]);
check('the existing group chat is returned', out.structured, {
  conversationId: 'spaces/G-EXACT',
  conversationType: 'GROUP_CHAT',
  lastActiveTimestamp: '2026-12-01T10:00:00Z',
});

const PAGED = [SAM, KIM, user('paged@example.org')];
out = await call('group chat of three others; page one holds only a chat missing a person, page two the exact one', {
  members: ['sam@example.org', 'kim@example.org', 'paged@example.org'],
});
check('two lookups; page three is never requested; nothing written', out.requests, [
  READ,
  findGroups(PAGED),
  findGroups(PAGED, 'page-2'),
]);
check('the chat with caller plus three (count 4), not the one with count 3', id(out), 'spaces/G-PAGE2');

const MISS = [SAM, KIM, user('miss@example.org')];
out = await call('group chat of three others; every page holds only chats missing people, or nothing', {
  members: ['sam@example.org', 'kim@example.org', 'miss@example.org'],
});
check('every page read, then one spaces.setup for GROUP_CHAT; no patch', out.requests, [
  READ,
  findGroups(MISS),
  findGroups(MISS, 'page-2'),
  findGroups(MISS, 'page-3'),
  setup({ space: { spaceType: 'GROUP_CHAT' }, memberships: MISS.map(human) }),
]);
check('the new group chat', id(out), 'spaces/G-NEW');

out = await call('the same miss with historyOn false', {
  members: ['sam@example.org', 'kim@example.org', 'miss@example.org'],
  historyOn: false,
});
check('lookups, setup, then the patch on the new chat; the chats missing people are never patched', out.requests, [
  READ,
  findGroups(MISS),
  findGroups(MISS, 'page-2'),
  findGroups(MISS, 'page-3'),
  setup({ space: { spaceType: 'GROUP_CHAT' }, memberships: MISS.map(human) }),
  patch('spaces/G-NEW', 'HISTORY_OFF'),
]);

out = await call('group chat with historyOn true; the exact chat reports HISTORY_ON', {
  members: ['sam@example.org', 'kim@example.org'],
  historyOn: true,
});
check('one lookup and nothing written', out.requests, [READ, findGroups([SAM, KIM])]);
check('the existing group chat is returned', id(out), 'spaces/G-EXACT');

out = await call('group chat with historyOn false; the exact chat reports HISTORY_ON', {
  members: ['sam@example.org', 'kim@example.org'],
  historyOn: false,
});
check('one lookup, no setup, no patch', out.requests, [READ, findGroups([SAM, KIM])]);
check(
  'FAILED_PRECONDITION naming the conversation and both states',
  out.isError &&
    out.text.includes(
      'FAILED_PRECONDITION: the existing conversation spaces/G-EXACT reports HISTORY_ON, not the requested HISTORY_OFF.',
    ),
  true,
);

out = await call('group chat with historyOn true; the exact chat reports no history state', {
  members: ['sam@example.org', 'kim@example.org', 'nostate@example.org'],
  historyOn: true,
});
check('one lookup, no setup, no patch', chatOnly(out.requests).map((request) => request.method), ['GET']);
check('FAILED_PRECONDITION', out.isError && out.text.includes('FAILED_PRECONDITION'), true);

out = await call('group chat; Google returns a chat without its member count', {
  members: ['sam@example.org', 'kim@example.org', 'nocount@example.org'],
});
check('one lookup; nothing created', chatOnly(out.requests).map((request) => request.method), ['GET']);
check('an error saying the chat cannot be judged', out.isError && out.text.includes('without its member count'), true);

out = await call('group chat; the lookup is refused with HTTP 403', {
  members: ['sam@example.org', 'denied@example.org'],
});
check('one lookup; nothing created', chatOnly(out.requests).map((request) => request.method), ['GET']);
check("an error carrying Google's message", out.isError && out.text.includes('Membership scope missing (stand-in).'), true);

out = await call('group chat of 20 others, none existing', {
  members: Array.from({ length: 20 }, (_, i) => `p${i}@example.org`),
}, { members: 'p0..p19@example.org' });
check('one lookup with 20 repeated users, then one setup', chatOnly(out.requests).map((request) => `${request.method} ${request.path}`), [
  'GET /v1/spaces:findGroupChats',
  'POST /v1/spaces:setup',
]);
check('20 users on the lookup', (chatOnly(out.requests)[0]?.query.users as string[]).length, 20);
check('20 memberships on the setup', (chatOnly(out.requests)[1]?.body as { memberships: unknown[] }).memberships.length, 20);

// Failures after or during the write ------------------------------------------
out = await call('named space with historyOn true; the patch is refused with HTTP 403 after setup', {
  displayName: 'Policy locked',
  historyOn: true,
});
check('setup, then one patch, and no second attempt at either', out.requests, [
  READ,
  setup({ space: { spaceType: 'SPACE', displayName: 'Policy locked' } }),
  patch('spaces/POLICY', 'HISTORY_ON'),
]);
check('an error', out.isError, true);
check(
  'the error names the conversation that now exists and says not to create it again',
  out.text.includes(
    'Setting message history to HISTORY_ON failed after the conversation spaces/POLICY was set up. It exists with its default history; do not create it again. Google said: History is fixed by the organization (stand-in).',
  ),
  true,
);

out = await call('named space with historyOn true; the patch answers HTTP 503 after setup', {
  displayName: 'Patch flaky',
  historyOn: true,
});
check('one POST and one PATCH: neither the client nor the server repeats the write', chatOnly(out.requests).map((request) => request.method), [
  'POST',
  'PATCH',
]);
check('an error naming the conversation', out.isError && out.text.includes('spaces/PATCHFLAKY'), true);

out = await call('named space; setup answers HTTP 503', { displayName: 'Flaky', historyOn: true });
check('exactly one POST: the setup is not replayed, and history is not touched', chatOnly(out.requests).map((request) => request.method), ['POST']);
check('an error', out.isError, true);

out = await call('named space; setup answers HTTP 409 ALREADY_EXISTS', { displayName: 'Taken', historyOn: true });
check('exactly one POST and no patch', chatOnly(out.requests).map((request) => request.method), ['POST']);
check("an error carrying Google's message", out.isError && out.text.includes('ALREADY_EXISTS'), true);

// The account's own address among the members -----------------------------------
out = await call('the account and one other person, without a display name', {
  members: ['ME@example.org', 'sam@example.org'],
});
check('a DIRECT_MESSAGE with the other person alone: the account is not a member and is not counted', out.requests, [
  READ,
  setup(DM_BODY(SAM)),
]);

out = await call('the account and one other person, with historyOn true', {
  members: ['sam@example.org', 'me@example.org'],
  historyOn: true,
});
check('the direct message lookup names the other person', out.requests, [READ, findDm(SAM)]);
check('the existing direct message is returned', id(out), 'spaces/DM-EXISTING');

out = await call('the account and two other people, without a display name', {
  members: ['me@example.org', 'sam@example.org', 'Me@Example.org', 'kim@example.org'],
});
check('a group chat lookup for the two others alone', out.requests, [READ, findGroups([SAM, KIM])]);
check('the chat of caller plus two (count 3) is reused, so the account was not counted twice', id(out), 'spaces/G-EXACT');

out = await call('the account and three other people, none of whose chats is exact', {
  members: ['sam@example.org', 'kim@example.org', 'miss@example.org', 'me@example.org'],
});
check('the GROUP_CHAT setup carries the three others and not the account', out.requests.at(-1), setup({ space: { spaceType: 'GROUP_CHAT' }, memberships: MISS.map(human) }));

out = await call('named space whose members include the account', {
  displayName: 'Launch',
  members: ['me@example.org', 'sam@example.org'],
});
check('the account is not among the memberships', out.requests, [
  READ,
  setup({ space: { spaceType: 'SPACE', displayName: 'Launch' }, memberships: [human(SAM)] }),
]);

out = await call('named space whose only member is the account', { displayName: 'Launch', members: ['me@example.org'] });
check('memberships is absent from the body', out.requests, [
  READ,
  setup({ space: { spaceType: 'SPACE', displayName: 'Launch' } }),
]);

out = await call('the account and 20 other people, with a display name', {
  displayName: 'Launch',
  members: ['me@example.org', ...Array.from({ length: 20 }, (_, i) => `p${i}@example.org`)],
}, { displayName: 'Launch', members: 'me@example.org, p0..p19@example.org' });
check('accepted: the limit of 20 counts the people who remain', out.isError, false);
check('20 memberships sent', (out.requests[1]?.body as { memberships: unknown[] }).memberships.length, 20);

out = await call('21 entries that name 20 people (one repeated in another case) with a display name', {
  displayName: 'Launch',
  members: [...Array.from({ length: 20 }, (_, i) => `p${i}@example.org`), 'P0@EXAMPLE.ORG'],
}, { displayName: 'Launch', members: 'p0..p19@example.org, P0@EXAMPLE.ORG' });
check('accepted: the limit counts unique people', out.isError, false);
check('20 memberships sent', (out.requests[1]?.body as { memberships: unknown[] }).memberships.length, 20);

// Refused after the account read, before any Chat request ---------------------
const late: [string, Record<string, unknown>, string, Record<string, unknown>?][] = [
  ["members that name only the account's own address", { members: ['Me@Example.org'] }, "members names only the account's own address"],
  ['21 other people without a display name', { members: Array.from({ length: 21 }, (_, i) => `p${i}@example.org`) }, 'members allows at most 20 unique email addresses', { members: 'p0..p20@example.org' }],
  ['21 other people with a display name', { displayName: 'Launch', members: Array.from({ length: 21 }, (_, i) => `p${i}@example.org`) }, 'members allows at most 20 unique email addresses', { displayName: 'Launch', members: 'p0..p20@example.org' }],
];
for (const [title, args, expected, show] of late) {
  out = await call(`refusal after the account read: ${title}`, args, show);
  check('refused', out.isError, true);
  check(`message names the reason ("${expected}")`, out.text.includes(expected), true);
  check('the account read is the only request; nothing reached the Chat stand-in', out.requests, [READ]);
}

// Consumer accounts -----------------------------------------------------------
for (const address of ['Me@Gmail.com', 'me@googlemail.com']) {
  account(address);
  out = await call(`consumer account ${address}: named space with externalUserAllowed true`, {
    displayName: 'Launch',
    externalUserAllowed: true,
    members: ['sam@example.org', address.toUpperCase()],
  });
  check('externalUserAllowed is absent from the body, and the account is not a member', out.requests, [
    READ,
    setup({ space: { spaceType: 'SPACE', displayName: 'Launch' }, memberships: [human(SAM)] }),
  ]);
}
account('me@gmail.com.example.org');
out = await call('an account on a domain that only begins with gmail.com: named space with externalUserAllowed true', {
  displayName: 'Launch',
  externalUserAllowed: true,
});
check('externalUserAllowed true is sent, as for any Workspace account', out.requests, [
  READ,
  setup({ space: { spaceType: 'SPACE', displayName: 'Launch', externalUserAllowed: true } }),
]);

// One person in several spellings -----------------------------------------------
// A Gmail account, reported by Gmail with dots and capitals, named among the members in other spellings.
const PEER = user('peer@example.org');
account('First.Last@gmail.com');
for (const self of ['firstlast@gmail.com', 'FIRST.LAST@gmail.com', 'f.i.r.s.t.l.a.s.t@googlemail.com']) {
  out = await call(`Gmail account first.last@gmail.com named as ${self}, and one other person`, {
    members: [self, 'peer@example.org'],
  });
  check('a DIRECT_MESSAGE with the other person alone, and no group chat lookup', out.requests, [READ, setup(DM_BODY(PEER))]);
  check('a direct message is returned', (out.structured as { conversationType?: string } | undefined)?.conversationType, 'DIRECT_MESSAGE');
}

out = await call('Gmail account first.last@gmail.com named as firstlast@googlemail.com, and one other person, with historyOn true', {
  members: ['sam@example.org', 'firstlast@googlemail.com'],
  historyOn: true,
});
check('the direct message lookup names the other person alone', out.requests, [READ, findDm(SAM)]);
check('the existing direct message is returned', id(out), 'spaces/DM-EXISTING');

out = await call('Gmail account first.last@gmail.com named as f.irstlast@gmail.com, and two other people', {
  members: ['f.irstlast@gmail.com', 'sam@example.org', 'kim@example.org'],
});
check('a group chat lookup for the two others alone', out.requests, [READ, findGroups([SAM, KIM])]);
check('the chat of caller plus two (count 3) is reused, so the account was not counted', id(out), 'spaces/G-EXACT');

out = await call('refusal after the account read: members that name only the Gmail account, in two other spellings', {
  members: ['firstlast@gmail.com', 'first.last@googlemail.com'],
});
check('refused', out.isError, true);
check("message names the reason (\"members names only the account's own address\")", out.text.includes("members names only the account's own address"), true);
check('the account read is the only request; nothing reached the Chat stand-in', out.requests, [READ]);

out = await call('named space whose only member is the Gmail account in another spelling, with externalUserAllowed true', {
  displayName: 'Launch',
  externalUserAllowed: true,
  members: ['firstlast@gmail.com'],
});
check('memberships and externalUserAllowed are both absent from the body', out.requests, [
  READ,
  setup({ space: { spaceType: 'SPACE', displayName: 'Launch' } }),
]);

out = await call('Gmail account first.last@gmail.com and another Gmail username, first.lost@gmail.com', {
  members: ['firstlast@gmail.com', 'first.lost@gmail.com'],
});
check('another username is another person: a direct message with it', out.requests, [
  READ,
  setup(DM_BODY(user('first.lost@gmail.com'))),
]);

out = await call('Gmail account first.last@gmail.com named with a +tag suffix, which is not folded', {
  members: ['firstlast+chat@gmail.com'],
});
check('the +tag address is sent as another person: a direct message with it', out.requests, [
  READ,
  setup(DM_BODY(user('firstlast+chat@gmail.com'))),
]);

// A Workspace account naming Gmail people in several spellings.
account('Me@Example.org');
const SAM_LEE = user('sam.lee@gmail.com');
out = await call('one Gmail peer named in three spellings', {
  members: ['Sam.Lee@gmail.com', 'samlee@gmail.com', 's.a.m.lee@googlemail.com'],
});
check('a DIRECT_MESSAGE with one membership, in the first spelling given, lowercased, with its dots; no group chat lookup', out.requests, [
  READ,
  setup(DM_BODY(SAM_LEE)),
]);
check('a direct message is returned', (out.structured as { conversationType?: string } | undefined)?.conversationType, 'DIRECT_MESSAGE');

out = await call('one Gmail peer named in two spellings, the undotted one first, with historyOn false', {
  members: ['samlee@gmail.com', 'sam.lee@gmail.com'],
  historyOn: false,
});
check('one direct message lookup under the first spelling given; nothing written', out.requests, [
  READ,
  findDm(user('samlee@gmail.com')),
]);
check('the existing direct message is returned', id(out), 'spaces/DM-EXISTING');

out = await call('one Gmail peer in two spellings and one Workspace peer', {
  members: ['sam.lee@gmail.com', 'kim@example.org', 'samlee@googlemail.com'],
});
check('a group chat of two: the lookup and the setup each name two people', out.requests, [
  READ,
  findGroups([SAM_LEE, KIM]),
  setup({ space: { spaceType: 'GROUP_CHAT' }, memberships: [SAM_LEE, KIM].map(human) }),
]);

out = await call('named space whose members name one Gmail peer twice', {
  displayName: 'Launch',
  members: ['sam.lee@gmail.com', 'SamLee@Gmail.com', 'kim@example.org'],
});
check('two memberships', out.requests, [
  READ,
  setup({ space: { spaceType: 'SPACE', displayName: 'Launch' }, memberships: [SAM_LEE, KIM].map(human) }),
]);

out = await call('one Gmail peer and the same username with a +tag suffix, which is not folded', {
  members: ['sam.lee@gmail.com', 'samlee+chat@gmail.com'],
});
check('counted as two people: a group chat lookup and setup naming both', out.requests, [
  READ,
  findGroups([SAM_LEE, user('samlee+chat@gmail.com')]),
  setup({ space: { spaceType: 'GROUP_CHAT' }, memberships: [SAM_LEE, user('samlee+chat@gmail.com')].map(human) }),
]);

out = await call('21 entries that name 20 people (one Gmail peer in two spellings) with a display name', {
  displayName: 'Launch',
  members: [...Array.from({ length: 19 }, (_, i) => `p${i}@example.org`), 'dot.ted@gmail.com', 'dotted@googlemail.com'],
}, { displayName: 'Launch', members: 'p0..p18@example.org, dot.ted@gmail.com, dotted@googlemail.com' });
check('accepted: the limit counts people, not spellings', out.isError, false);
const sent = (out.requests[1]?.body as { memberships?: { member: { name: string } }[] } | undefined)?.memberships;
check('20 memberships sent', sent?.length, 20);
check('the Gmail peer is sent once, in the first spelling given', sent?.at(-1)?.member.name, user('dot.ted@gmail.com'));

// Dots on any other domain tell two people apart.
const DOTTED = user('sam.lee@example.org');
const UNDOTTED = user('samlee@example.org');
out = await call('two Workspace addresses that differ only by dots', {
  members: ['sam.lee@example.org', 'samlee@example.org'],
});
check('two people: a group chat lookup and a GROUP_CHAT setup naming both', out.requests, [
  READ,
  findGroups([DOTTED, UNDOTTED]),
  setup({ space: { spaceType: 'GROUP_CHAT' }, memberships: [DOTTED, UNDOTTED].map(human) }),
]);

out = await call('refusal after the account read: 21 Workspace addresses, two of which differ only by dots, with a display name', {
  displayName: 'Launch',
  members: [...Array.from({ length: 19 }, (_, i) => `p${i}@example.org`), 'dot.ted@example.org', 'dotted@example.org'],
}, { displayName: 'Launch', members: 'p0..p18@example.org, dot.ted@example.org, dotted@example.org' });
check('refused: they are 21 people', out.isError && out.text.includes('members allows at most 20 unique email addresses'), true);
check('the account read is the only request; nothing reached the Chat stand-in', out.requests, [READ]);

account('Sam.Lee@Example.org');
out = await call('Workspace account sam.lee@example.org, itself, and samlee@example.org', {
  members: ['samlee@example.org', 'sam.lee@example.org'],
});
check('the undotted address is another person and is kept: a direct message with it', out.requests, [
  READ,
  setup(DM_BODY(UNDOTTED)),
]);

account('first.last@mail.gmail.com');
out = await call('an account on a subdomain of gmail.com, and its undotted spelling', {
  members: ['firstlast@mail.gmail.com'],
});
check('not Gmail: the undotted address is another person', out.requests, [
  READ,
  setup(DM_BODY(user('firstlast@mail.gmail.com'))),
]);

// The account cannot be read --------------------------------------------------
profile = fail(403, 'PERMISSION_DENIED', 'Mail service not enabled (stand-in).');
out = await call('the Gmail profile read is refused with HTTP 403', { displayName: 'Launch', historyOn: true });
check('the account read is the only request; nothing is looked up or set up', out.requests, [READ]);
check("an error carrying Google's message", out.isError && out.text.includes('Mail service not enabled (stand-in).'), true);

profile = { status: 200, body: { messagesTotal: 1 } };
out = await call('the Gmail profile reply carries no address', { members: ['sam@example.org'] });
check('the account read is the only request; nothing is looked up or set up', out.requests, [READ]);
check('an error', out.isError, true);

// Stale credentials on the account read ---------------------------------------
account('Me@Example.org');
const stale = await connect('stale-account');
out = await call(
  'the stored token has expired and Google refuses the refresh with invalid_grant',
  { displayName: 'Launch', historyOn: true },
  undefined,
  stale.client,
);
check('one refused token request; no account read, no Chat request, and no replay after the server reloads the client', out.requests, [
  { host: OAUTH, method: 'POST', path: '/token', query: {}, body: { form: ['client_id', 'client_secret', 'grant_type', 'refresh_token'] } },
]);
check(
  'the server recognizes stale credentials through the unwrapped error and hands the retry back',
  out.isError && out.text.includes('(stale credentials, now reloaded from disk; retry create_conversation)'),
  true,
);
await stale.client.close();
await stale.mcp.close();

// Refused before any request, the account read included ------------------------
const refusals: [string, Record<string, unknown>, string, Record<string, unknown>?][] = [
  ['no displayName and no members', {}, 'Provide displayName, members, or both.'],
  ['historyOn alone', { historyOn: true }, 'Provide displayName, members, or both.'],
  ['an empty members list', { members: [] }, 'Provide displayName, members, or both.'],
  ['a member that is not one email address', { members: ['users/123'] }, 'Each members entry must be a single email address.'],
  ['an empty displayName', { displayName: '' }, 'displayName must hold 1 to 128 characters'],
  ['an empty displayName with one member', { displayName: '', members: ['sam@example.org'] }, 'displayName must hold 1 to 128 characters'],
  ['an empty displayName with two members', { displayName: '', members: ['sam@example.org', 'kim@example.org'] }, 'displayName must hold 1 to 128 characters'],
  ['description on a direct message', { members: ['sam@example.org'], description: 'Q4 plans' }, 'apply only to a named space'],
  ['description on a group chat', { members: ['sam@example.org', 'kim@example.org'], description: 'Q4 plans' }, 'apply only to a named space'],
  ['an empty description on a direct message', { members: ['sam@example.org'], description: '' }, 'apply only to a named space'],
  ['an empty description on a group chat', { members: ['sam@example.org', 'kim@example.org'], description: '' }, 'apply only to a named space'],
  ['externalUserAllowed true on a direct message', { members: ['sam@example.org'], externalUserAllowed: true }, 'apply only to a named space'],
  ['externalUserAllowed true on a group chat', { members: ['sam@example.org', 'kim@example.org'], externalUserAllowed: true }, 'apply only to a named space'],
  ['externalUserAllowed false on a direct message', { members: ['sam@example.org'], externalUserAllowed: false }, 'apply only to a named space'],
  ['externalUserAllowed false on a group chat', { members: ['sam@example.org', 'kim@example.org'], externalUserAllowed: false }, 'apply only to a named space'],
  ['a 129-character displayName', { displayName: 'n'.repeat(129) }, 'displayName must hold 1 to 128 characters', { displayName: "'n' x 129" }],
  ['a 4097-character description', { displayName: 'Launch', description: 'd'.repeat(4097) }, 'description allows at most 4096 characters.', { displayName: 'Launch', description: "'d' x 4097" }],
  ['an unknown input key (requestId)', { displayName: 'Launch', requestId: 'r1' }, 'Invalid arguments for create_conversation'],
  ['a wrongly typed field', { members: 'sam@example.org' }, 'Invalid arguments for create_conversation'],
];
for (const [title, args, expected, show] of refusals) {
  out = await call(`refusal: ${title}`, args, show);
  check('refused', out.isError, true);
  check(`message names the reason ("${expected}")`, out.text.includes(expected), true);
  check('no request at all: neither the account read nor anything to Chat', out.requests, []);
}

// Across the run --------------------------------------------------------------
console.log('\n## across every request in this run');
const routes = [
  ...new Set(everyRequest.map((request) => `${request.method} ${request.host}${request.path.replace(/^\/v1\/spaces\/[^/:]+$/, '/v1/spaces/{space}')}`)),
].sort();
check('only these five Google methods, and the one refused token refresh, were requested', routes, [
  `GET ${CHAT}/v1/spaces:findDirectMessage`,
  `GET ${CHAT}/v1/spaces:findGroupChats`,
  `GET ${GMAIL}/gmail/v1/users/me/profile`,
  `PATCH ${CHAT}/v1/spaces/{space}`,
  `POST ${CHAT}/v1/spaces:setup`,
  `POST ${OAUTH}/token`,
]);
check('no request was addressed to any other host', refusedHosts, []);
check(
  'every call that reached Chat read the account exactly once, before its first Chat request',
  everyCall
    .filter(({ requests }) => chatOnly(requests).length > 0)
    .filter(({ requests }) => canonical(requests[0]) !== canonical(READ) || requests.filter((request) => request.host === GMAIL).length !== 1)
    .map(({ title }) => title),
  [],
);
check(
  'no call read the account more than once',
  everyCall.filter(({ requests }) => requests.filter((request) => request.host === GMAIL).length > 1).map(({ title }) => title),
  [],
);
check(
  'the account read and every Chat request carried the same stored access token',
  [...new Set(everyBearer.filter((_bearer, index) => everyRequest[index]?.host !== OAUTH))],
  ['Bearer fake-access'],
);
const keys = [...new Set(chatOnly(everyRequest).flatMap((request) => Object.keys(request.query)))].sort();
check('Chat query keys ever sent (no requestId, no useAdminAccess)', keys, [
  'name',
  'pageSize',
  'pageToken',
  'spaceView',
  'updateMask',
  'users',
]);
const patches = everyRequest.filter((request) => request.method === 'PATCH');
check(
  'every PATCH carried updateMask=space_history_state and a body with spaceHistoryState alone',
  patches.every(
    (request) =>
      canonical(request.query) === canonical({ updateMask: 'space_history_state' }) &&
      Object.keys(request.body as object).join() === 'spaceHistoryState',
  ),
  true,
);
check(
  'every PATCH targeted a named space or group chat that the same call had just set up',
  [...new Set(patches.map((request) => request.path.slice('/v1/'.length)))].sort(),
  ['spaces/G-NEW', 'spaces/NEW', 'spaces/PATCHFLAKY', 'spaces/POLICY'],
);
const directMessageCalls = everyCall.filter(({ requests }) =>
  requests.some(
    (request) =>
      request.path === '/v1/spaces:findDirectMessage' ||
      (request.path === '/v1/spaces:setup' && (request.body as { space: { spaceType: string } }).space.spaceType === 'DIRECT_MESSAGE'),
  ),
);
check(
  `no PATCH in any of the ${directMessageCalls.length} calls that looked up or set up a direct message`,
  directMessageCalls.filter(({ requests }) => requests.some((request) => request.method === 'PATCH')).length,
  0,
);
const setups = everyRequest.filter((request) => request.path === '/v1/spaces:setup');
const members = setups.flatMap(
  (request) => (request.body as { memberships?: { member: { name: string; type: string } }[] }).memberships ?? [],
);
check(
  'every member in every setup body is a HUMAN named users/{lowercased email}',
  members.every(({ member }) => member.type === 'HUMAN' && /^users\/[^A-Z\s]+@[^A-Z\s]+$/.test(member.name)),
  true,
);
/** The probe's own rule for one person, written apart from the suite's: lowercase, and for the two Gmail domains no dots and one domain. */
function person(address: string): string {
  const lowered = address.toLowerCase();
  const at = lowered.lastIndexOf('@');
  const [local, domain] = [lowered.slice(0, at), lowered.slice(at + 1)];
  return domain === 'gmail.com' || domain === 'googlemail.com' ? `${local.split('.').join('')}@(gmail)` : lowered;
}
/** Every person a call named to Chat, in a setup body or a lookup. */
const named = (requests: Wire[]) =>
  requests.flatMap((request) => [
    ...(((request.body as { memberships?: { member: { name: string } }[] } | undefined)?.memberships ?? []).map(({ member }) => member.name)),
    ...([] as string[]).concat(request.query.users ?? [], request.host === CHAT ? (request.query.name ?? []) : []),
  ]).map((name) => name.slice('users/'.length));
check(
  'no setup body and no lookup ever named the account the call was made as, in any spelling of it',
  everyCall
    .filter(({ requests, account: self }) => self !== undefined && named(requests).some((email) => person(email) === person(self)))
    .map(({ title }) => title),
  [],
);
check(
  'no setup body and no lookup ever named one person twice',
  everyCall
    .filter(({ requests }) =>
      requests.some((request) => {
        const people = named([request]).map(person);
        return new Set(people).size !== people.length;
      }),
    )
    .map(({ title }) => title),
  [],
);
check(
  'no setup body carried a requestId',
  setups.some((request) => 'requestId' in (request.body as object)),
  false,
);
console.log(`  calls made: ${everyCall.length}; requests observed: ${everyRequest.length} (${everyRequest.filter((request) => request.host === GMAIL).length} account reads, ${patches.length} PATCH, ${setups.length} setup)`);

await client.close();
await mcp.close();
await new Promise<void>((resolve) => http.close(() => resolve()));
globalThis.fetch = realFetch;
rmSync(credentials, { recursive: true, force: true });

console.log(`\n# ${failures.length === 0 ? 'ALL CHECKS PASSED' : `${failures.length} CHECK(S) FAILED`}`);
process.exit(failures.length === 0 ? 0 : 1);
