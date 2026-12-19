/**
 * Wire probe for create_conversation.
 *
 * Drives the tool end to end without any Google account or credential:
 *
 *   MCP client --(tools/list, tools/call over the SDK's in-memory transport)-->
 *   the suite's own createServer(chat service) -->
 *   the real @googleapis/chat generated client -->
 *   a loopback HTTP server standing in for chat.googleapis.com.
 *
 * It prints, per case, the arguments sent, every HTTP request the generated
 * client put on the wire (method, decoded path, decoded query with repeated
 * keys kept as lists, and the JSON body), and the MCP result. Every
 * expectation is asserted; any mismatch exits non-zero.
 *
 * Run from the repository root at the commit under proof:
 *   bun run proof/wire-probe.ts [tool-definition-output.json]
 */
import { writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { chat } from '@googleapis/chat';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { service } from '../src/chat/service.js';
import { createServer } from '../src/lib/server.js';

type Query = Record<string, string | string[]>;
type Wire = { method: string; path: string; query: Query; body?: unknown };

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

/** What the stand-in answers. Any path, verb, or parameter the plan does not name is refused, so a wrong request fails loudly. */
function answer({ method, path, query, body }: Wire): { status: number; body: unknown } {
  if (method === 'GET' && path === '/v1/spaces:findDirectMessage') {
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
    if (query.name === user('nostate@example.org')) return dm();
    if (query.name === user('denied@example.org')) {
      return fail(403, 'PERMISSION_DENIED', 'Permission denied (stand-in).');
    }
    return fail(404, 'NOT_FOUND', 'Direct message not found (stand-in).');
  }
  if (method === 'GET' && path === '/v1/spaces:findGroupChats') {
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
  if (method === 'POST' && path === '/v1/spaces:setup') {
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
      const peer = memberships?.[0]?.member.name;
      return {
        status: 200,
        body: {
          // Setup returns the existing direct message for sam, and a new one for anyone else.
          name: peer === SAM ? 'spaces/DM-EXISTING' : 'spaces/DM-NEW',
          spaceType: 'DIRECT_MESSAGE',
          singleUserBotDm: false,
          lastActiveTime: '2026-12-03T08:00:00Z',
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
  const patched = /^\/v1\/(spaces\/[^/:]+)$/.exec(path);
  if (method === 'PATCH' && patched) {
    if (patched[1] === 'spaces/POLICY') {
      return fail(403, 'PERMISSION_DENIED', 'History is fixed by the organization (stand-in).');
    }
    if (patched[1] === 'spaces/PATCHFLAKY') {
      return fail(503, 'UNAVAILABLE', 'Backend unavailable (stand-in).');
    }
    return { status: 200, body: { name: patched[1], spaceHistoryState: (body as { spaceHistoryState: string }).spaceHistoryState } };
  }
  return fail(501, 'UNIMPLEMENTED', `no stand-in for ${method} ${path}`);
}

const wire: Wire[] = [];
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
    const request: Wire = {
      method: req.method ?? '',
      path: decodeURIComponent(url.pathname),
      query,
      ...(text ? { body: JSON.parse(text) } : {}),
    };
    wire.push(request);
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
// No auth option: the client sends no credential, and rootUrl keeps every request on loopback.
const standIn = chat({ version: 'v1', rootUrl: `http://127.0.0.1:${port}/` });
const mcp = await createServer({ ...service, client: async () => standIn }, 'proof-account');
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await mcp.connect(serverSide);
const client = new Client({ name: 'wire-probe', version: '0' });
await client.connect(clientSide);

const head = Bun.spawnSync(['git', 'rev-parse', 'HEAD']).stdout.toString().trim();
console.log(`# head: ${head}`);
console.log(`# stand-in Chat API on 127.0.0.1:${port}; no Google host is contacted and no credential is loaded\n`);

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
const described = (name: string) =>
  (definition?.inputSchema.properties as Record<string, { description?: string }>)[name]?.description ?? '';
check(
  'externalUserAllowed carries the confirmation requirement',
  described('externalUserAllowed').includes("Setting this to true always requires the user's confirmation first."),
  true,
);
check(
  'historyOn carries the confirmation requirement',
  described('historyOn').includes("Setting either value always requires the user's confirmation first."),
  true,
);
check(
  'the tool description carries both confirmations',
  (definition?.description ?? '').includes(
    'Confirm with the user before setting externalUserAllowed to true or giving historyOn.',
  ),
  true,
);
check('members says to leave the caller out', described('members').includes('excluding the caller'), true);
const definitionPath = process.argv[2];
if (definitionPath) {
  writeFileSync(definitionPath, `${JSON.stringify(definition, null, 2)}\n`);
  console.log(`  wrote the served definition to ${definitionPath.split('/').pop()}`);
}

// ---- tools/call -------------------------------------------------------------
type Outcome = { isError: boolean; structured: unknown; text: string; requests: Wire[] };
const everyRequest: Wire[] = [];
async function call(title: string, args: Record<string, unknown>, show = args): Promise<Outcome> {
  wire.length = 0;
  const result = await client.callTool({ name: 'create_conversation', arguments: args });
  const requests = [...wire];
  everyRequest.push(...requests);
  const content = result.content as { type: string; text: string }[];
  const outcome = {
    isError: result.isError === true,
    structured: result.structuredContent,
    text: content[0]?.text ?? '',
    requests,
  };
  console.log(`\n## ${title}`);
  console.log(`  arguments: ${JSON.stringify(show)}`);
  if (requests.length === 0) console.log('  http: (no request)');
  for (const request of requests) {
    const body = request.body === undefined ? '' : ` body ${canonical(request.body)}`;
    console.log(`  http: ${request.method} ${request.path} ${canonical(request.query)}${body}`);
  }
  console.log(
    outcome.isError ? `  error: ${outcome.text}` : `  result: ${JSON.stringify(outcome.structured)}`,
  );
  return outcome;
}
const human = (name: string) => ({ member: { name, type: 'HUMAN' } });
const setup = (body: unknown): Wire => ({ method: 'POST', path: '/v1/spaces:setup', query: {}, body });
const findDm = (name: string): Wire => ({ method: 'GET', path: '/v1/spaces:findDirectMessage', query: { name } });
const findGroups = (users: string[], pageToken?: string): Wire => ({
  method: 'GET',
  path: '/v1/spaces:findGroupChats',
  query: { users, spaceView: 'SPACE_VIEW_EXPANDED', pageSize: '30', ...(pageToken ? { pageToken } : {}) },
});
const patch = (name: string, spaceHistoryState: string): Wire => ({
  method: 'PATCH',
  path: `/v1/${name}`,
  query: { updateMask: 'space_history_state' },
  body: { spaceHistoryState },
});
const DM_BODY = (name: string) => ({
  space: { spaceType: 'DIRECT_MESSAGE', singleUserBotDm: false },
  memberships: [human(name)],
});

// Named spaces ----------------------------------------------------------------
let out = await call('named space with description, external access, and members named twice in mixed case', {
  displayName: 'Launch',
  description: 'Q4 plans',
  externalUserAllowed: true,
  members: ['sam@example.org', 'Kim@Example.org', 'SAM@example.org'],
});
check('one spaces.setup, no lookup, members unique and lowercased as users/{email} HUMAN', out.requests, [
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

out = await call('named space from a display name alone, externalUserAllowed false', {
  displayName: 'Launch',
  externalUserAllowed: false,
});
check('externalUserAllowed, spaceDetails, and memberships are all absent from the body', out.requests, [
  setup({ space: { spaceType: 'SPACE', displayName: 'Launch' } }),
]);

out = await call('the same named space asked for again', { displayName: 'Launch', externalUserAllowed: false });
check('a second spaces.setup and still no lookup (a named space is always new)', out.requests, [
  setup({ space: { spaceType: 'SPACE', displayName: 'Launch' } }),
]);

for (const [historyOn, state] of [
  [true, 'HISTORY_ON'],
  [false, 'HISTORY_OFF'],
] as const) {
  out = await call(`named space with historyOn ${historyOn}`, { displayName: 'Launch', historyOn });
  check(`setup, then one PATCH whose mask is space_history_state and whose body is only ${state}`, out.requests, [
    setup({ space: { spaceType: 'SPACE', displayName: 'Launch' } }),
    patch('spaces/NEW', state),
  ]);
  check('the conversation setup returned', (out.structured as { conversationId?: string }).conversationId, 'spaces/NEW');
}

out = await call('named space at the limits: 128-character name, 4096-character description, 20 members', {
  displayName: 'n'.repeat(128),
  description: 'd'.repeat(4096),
  members: Array.from({ length: 20 }, (_, i) => `p${i}@example.org`),
}, { displayName: "'n' x 128", description: "'d' x 4096", members: 'p0..p19@example.org' });
check('accepted: one setup', out.requests.length, 1);
check('20 memberships sent', (out.requests[0]?.body as { memberships: unknown[] }).memberships.length, 20);
check('not an error', out.isError, false);

// Direct messages -------------------------------------------------------------
out = await call('direct message without historyOn', { members: ['Sam@Example.org'] });
check('one spaces.setup and no lookup; singleUserBotDm false', out.requests, [setup(DM_BODY(SAM))]);
check('the direct message setup returned (an existing one, here)', out.structured, {
  conversationId: 'spaces/DM-EXISTING',
  conversationType: 'DIRECT_MESSAGE',
  lastActiveTimestamp: '2026-12-03T08:00:00Z',
});

out = await call('direct message with historyOn true; the existing one reports HISTORY_ON', {
  members: ['sam@example.org'],
  historyOn: true,
});
check('one spaces.findDirectMessage and nothing written', out.requests, [findDm(SAM)]);
check('the existing direct message is returned', (out.structured as { conversationId?: string }).conversationId, 'spaces/DM-EXISTING');

out = await call('direct message with historyOn false; the existing one reports HISTORY_ON', {
  members: ['sam@example.org'],
  historyOn: false,
});
check('one lookup, no setup, no patch', out.requests, [findDm(SAM)]);
check('an error', out.isError, true);
check(
  'FAILED_PRECONDITION naming the conversation and both states',
  out.text.includes(
    'FAILED_PRECONDITION: the existing conversation spaces/DM-EXISTING reports HISTORY_ON, not the requested HISTORY_OFF.',
  ),
  true,
);

out = await call('direct message with historyOn true; the existing one reports HISTORY_OFF', {
  members: ['off@example.org'],
  historyOn: true,
});
check('one lookup, no setup, no patch', out.requests, [findDm(user('off@example.org'))]);
check('FAILED_PRECONDITION', out.isError && out.text.includes('FAILED_PRECONDITION'), true);

out = await call('direct message with historyOn true; the existing one reports no history state', {
  members: ['nostate@example.org'],
  historyOn: true,
});
check('one lookup, no setup, no patch', out.requests, [findDm(user('nostate@example.org'))]);
check(
  'FAILED_PRECONDITION, since it cannot be shown to match',
  out.isError && out.text.includes('reports no message history state, not the requested HISTORY_ON'),
  true,
);

out = await call('direct message with historyOn false; the real client raises HTTP 404 on the lookup', {
  members: ['new@example.org'],
  historyOn: false,
});
check('lookup (404), then setup, then the history-only patch on what setup returned', out.requests, [
  findDm(user('new@example.org')),
  setup(DM_BODY(user('new@example.org'))),
  patch('spaces/DM-NEW', 'HISTORY_OFF'),
]);
check('not an error', out.isError, false);
check('the new direct message', (out.structured as { conversationId?: string }).conversationId, 'spaces/DM-NEW');

out = await call('direct message with historyOn true; the lookup is refused with HTTP 403', {
  members: ['denied@example.org'],
  historyOn: true,
});
check('exactly one request; nothing created', out.requests, [findDm(user('denied@example.org'))]);
check("an error carrying Google's message", out.isError && out.text.includes('Permission denied (stand-in).'), true);

// Group chats -----------------------------------------------------------------
out = await call('group chat; a chat with exactly these people exists', {
  members: ['sam@example.org', 'KIM@example.org', 'sam@example.org'],
});
check('one spaces.findGroupChats: users repeated, expanded view, page size 30; nothing written', out.requests, [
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
  findGroups(PAGED),
  findGroups(PAGED, 'page-2'),
]);
check('the chat with caller plus three (count 4), not the one with count 3', (out.structured as { conversationId?: string }).conversationId, 'spaces/G-PAGE2');

const MISS = [SAM, KIM, user('miss@example.org')];
out = await call('group chat of three others; every page holds only chats missing people, or nothing', {
  members: ['sam@example.org', 'kim@example.org', 'miss@example.org'],
});
check('every page read, then one spaces.setup for GROUP_CHAT; no patch', out.requests, [
  findGroups(MISS),
  findGroups(MISS, 'page-2'),
  findGroups(MISS, 'page-3'),
  setup({ space: { spaceType: 'GROUP_CHAT' }, memberships: MISS.map(human) }),
]);
check('the new group chat', (out.structured as { conversationId?: string }).conversationId, 'spaces/G-NEW');

out = await call('the same miss with historyOn false', {
  members: ['sam@example.org', 'kim@example.org', 'miss@example.org'],
  historyOn: false,
});
check('lookups, setup, then the patch on the new chat; the chats missing people are never patched', out.requests, [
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
check('one lookup and nothing written', out.requests, [findGroups([SAM, KIM])]);
check('the existing group chat is returned', (out.structured as { conversationId?: string }).conversationId, 'spaces/G-EXACT');

out = await call('group chat with historyOn false; the exact chat reports HISTORY_ON', {
  members: ['sam@example.org', 'kim@example.org'],
  historyOn: false,
});
check('one lookup, no setup, no patch', out.requests, [findGroups([SAM, KIM])]);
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
check('one lookup, no setup, no patch', out.requests.map((request) => request.method), ['GET']);
check('FAILED_PRECONDITION', out.isError && out.text.includes('FAILED_PRECONDITION'), true);

out = await call('group chat; Google returns a chat without its member count', {
  members: ['sam@example.org', 'kim@example.org', 'nocount@example.org'],
});
check('one lookup; nothing created', out.requests.map((request) => request.method), ['GET']);
check('an error saying the chat cannot be judged', out.isError && out.text.includes('without its member count'), true);

out = await call('group chat; the lookup is refused with HTTP 403', {
  members: ['sam@example.org', 'denied@example.org'],
});
check('one lookup; nothing created', out.requests.map((request) => request.method), ['GET']);
check("an error carrying Google's message", out.isError && out.text.includes('Membership scope missing (stand-in).'), true);

out = await call('group chat of 20 others, none existing', {
  members: Array.from({ length: 20 }, (_, i) => `p${i}@example.org`),
}, { members: 'p0..p19@example.org' });
check('one lookup with 20 repeated users, then one setup', out.requests.map((request) => `${request.method} ${request.path}`), [
  'GET /v1/spaces:findGroupChats',
  'POST /v1/spaces:setup',
]);
check('20 users on the lookup', (out.requests[0]?.query.users as string[]).length, 20);
check('20 memberships on the setup', (out.requests[1]?.body as { memberships: unknown[] }).memberships.length, 20);

// Failures after or during the write ------------------------------------------
out = await call('named space with historyOn true; the patch is refused with HTTP 403 after setup', {
  displayName: 'Policy locked',
  historyOn: true,
});
check('setup, then one patch, and no second attempt at either', out.requests, [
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
check('one POST and one PATCH: neither the client nor the server repeats the write', out.requests.map((request) => request.method), [
  'POST',
  'PATCH',
]);
check('an error naming the conversation', out.isError && out.text.includes('spaces/PATCHFLAKY'), true);

out = await call('named space; setup answers HTTP 503', { displayName: 'Flaky', historyOn: true });
check('exactly one POST: the setup is not replayed, and history is not touched', out.requests.map((request) => request.method), ['POST']);
check('an error', out.isError, true);

out = await call('named space; setup answers HTTP 409 ALREADY_EXISTS', { displayName: 'Taken', historyOn: true });
check('exactly one POST and no patch', out.requests.map((request) => request.method), ['POST']);
check("an error carrying Google's message", out.isError && out.text.includes('ALREADY_EXISTS'), true);

// Refusals --------------------------------------------------------------------
const refusals: [string, Record<string, unknown>, string, Record<string, unknown>?][] = [
  ['no displayName and no members', {}, 'Provide displayName, members, or both.'],
  ['historyOn alone', { historyOn: true }, 'Provide displayName, members, or both.'],
  ['an empty members list', { members: [] }, 'Provide displayName, members, or both.'],
  ['a member that is not one email address', { members: ['users/123'] }, 'Each members entry must be a single email address.'],
  ['description on a direct message', { members: ['sam@example.org'], description: 'Q4 plans' }, 'apply only to a named space'],
  ['description on a group chat', { members: ['sam@example.org', 'kim@example.org'], description: 'Q4 plans' }, 'apply only to a named space'],
  ['externalUserAllowed true on a direct message', { members: ['sam@example.org'], externalUserAllowed: true }, 'apply only to a named space'],
  ['externalUserAllowed true on a group chat', { members: ['sam@example.org', 'kim@example.org'], externalUserAllowed: true }, 'apply only to a named space'],
  ['a 129-character displayName', { displayName: 'n'.repeat(129) }, 'displayName allows at most 128 characters.', { displayName: "'n' x 129" }],
  ['a 4097-character description', { displayName: 'Launch', description: 'd'.repeat(4097) }, 'description allows at most 4096 characters.', { displayName: 'Launch', description: "'d' x 4097" }],
  ['21 unique members without a name', { members: Array.from({ length: 21 }, (_, i) => `p${i}@example.org`) }, 'members allows at most 20 unique email addresses', { members: 'p0..p20@example.org' }],
  ['21 unique members with a name', { displayName: 'Launch', members: Array.from({ length: 21 }, (_, i) => `p${i}@example.org`) }, 'members allows at most 20 unique email addresses', { displayName: 'Launch', members: 'p0..p20@example.org' }],
  ['an unknown input key (requestId)', { displayName: 'Launch', requestId: 'r1' }, 'Invalid arguments for create_conversation'],
  ['a wrongly typed field', { members: 'sam@example.org' }, 'Invalid arguments for create_conversation'],
];
for (const [title, args, expected, show] of refusals) {
  out = await call(`refusal: ${title}`, args, show);
  check('refused', out.isError, true);
  check(`message names the reason ("${expected}")`, out.text.includes(expected), true);
  check('no request reached the stand-in', out.requests, []);
}

out = await call('21 entries that name 20 people (one repeated in another case) with a name', {
  displayName: 'Launch',
  members: [...Array.from({ length: 20 }, (_, i) => `p${i}@example.org`), 'P0@EXAMPLE.ORG'],
}, { displayName: 'Launch', members: 'p0..p19@example.org, P0@EXAMPLE.ORG' });
check('accepted: the limit counts unique people', out.isError, false);
check('20 memberships sent', (out.requests[0]?.body as { memberships: unknown[] }).memberships.length, 20);

// Across the run --------------------------------------------------------------
console.log('\n## across every request in this run');
const routes = [
  ...new Set(everyRequest.map((request) => `${request.method} ${request.path.replace(/^\/v1\/spaces\/[^/:]+$/, '/v1/spaces/{space}')}`)),
].sort();
check('only spaces.findDirectMessage, spaces.findGroupChats, spaces.setup, and spaces.patch were called', routes, [
  'GET /v1/spaces:findDirectMessage',
  'GET /v1/spaces:findGroupChats',
  'PATCH /v1/spaces/{space}',
  'POST /v1/spaces:setup',
]);
const keys = [...new Set(everyRequest.flatMap((request) => Object.keys(request.query)))].sort();
check('query keys ever sent (no requestId, no useAdminAccess)', keys, [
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
const existing = ['spaces/DM-EXISTING', 'spaces/G-EXACT', 'spaces/G-SUBSET', 'spaces/G-PAGE2', 'spaces/G-SUBSET-A', 'spaces/G-SUBSET-B', 'spaces/G-NOSTATE', 'spaces/G-NOCOUNT'];
check(
  'no PATCH ever targeted a conversation that existed before the call',
  patches.filter((request) => existing.includes(request.path.slice('/v1/'.length))).length,
  0,
);
const setups = everyRequest.filter((request) => request.path === '/v1/spaces:setup');
check(
  'every member in every setup body is a HUMAN named users/{lowercased email}',
  setups.every((request) =>
    ((request.body as { memberships?: { member: { name: string; type: string } }[] }).memberships ?? []).every(
      ({ member }) => member.type === 'HUMAN' && /^users\/[^A-Z\s]+@[^A-Z\s]+$/.test(member.name),
    ),
  ),
  true,
);
check(
  'no setup body carried a requestId',
  setups.some((request) => 'requestId' in (request.body as object)),
  false,
);
console.log(`  requests observed: ${everyRequest.length} (${patches.length} PATCH, ${setups.length} setup)`);

await client.close();
await mcp.close();
await new Promise<void>((resolve) => http.close(() => resolve()));

console.log(`\n# ${failures.length === 0 ? 'ALL CHECKS PASSED' : `${failures.length} CHECK(S) FAILED`}`);
process.exit(failures.length === 0 ? 0 : 1);
