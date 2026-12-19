/**
 * Wire probe for search_conversations.
 *
 * Drives the tool end to end without any Google account or credential:
 *
 *   MCP client --(tools/list, tools/call over the SDK's in-memory transport)-->
 *   the suite's own createServer(chat service) -->
 *   the real @googleapis/chat generated client -->
 *   a loopback HTTP server standing in for chat.googleapis.com.
 *
 * It prints, per case, the arguments sent, every HTTP request the generated
 * client put on the wire (method, decoded path, decoded query), and the MCP
 * result. Every expectation is asserted; any mismatch exits non-zero.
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

type Wire = { method: string; path: string; query: Record<string, string> };

const NAMED = 'spaceType = "SPACE"';
const GROUPS = 'spaceType = "GROUP_CHAT"';
const HUMANS = 'member.type = "HUMAN"';

const human = (email: string | undefined, state = 'JOINED') => ({
  name: 'spaces/x/members/1',
  state,
  member: { name: 'users/1', type: 'HUMAN', ...(email ? { email } : {}) },
});

/** What the stand-in answers. It refuses any filter or path the plan does not name, so a wrong request fails loudly. */
function answer({ path, query }: Wire): { status: number; body: unknown } {
  if (path === '/v1/spaces') {
    if (query.filter === NAMED) {
      if (query.pageToken === 'named-page-2') {
        return {
          status: 200,
          body: {
            spaces: [{ name: 'spaces/DDD', displayName: 'Launch retro', spaceType: 'SPACE' }],
          },
        };
      }
      return {
        status: 200,
        body: {
          spaces: [
            {
              name: 'spaces/AAA',
              displayName: 'Q4 Launch Team',
              spaceType: 'SPACE',
              lastActiveTime: '2026-12-01T10:00:00Z',
              createTime: '2026-01-01T00:00:00Z',
            },
            { name: 'spaces/BBB', displayName: 'Lunch', spaceType: 'SPACE' },
            { name: 'spaces/CCC', displayName: 'prelaunch', spaceType: 'SPACE' },
          ],
          nextPageToken: 'named-page-2',
        },
      };
    }
    if (query.filter === GROUPS) {
      return {
        status: 200,
        body: {
          spaces: [
            { name: 'spaces/G1', spaceType: 'GROUP_CHAT', lastActiveTime: '2026-12-02T09:00:00Z' },
            { name: 'spaces/G2', spaceType: 'GROUP_CHAT', displayName: 'Budget crew' },
            { name: 'spaces/G3', spaceType: 'GROUP_CHAT' },
          ],
          nextPageToken: 'group-page-2',
        },
      };
    }
    return { status: 400, body: { error: { code: 400, message: `unexpected filter ${query.filter}` } } };
  }
  if (path === '/v1/spaces:findDirectMessage') {
    if (query.name === 'users/sam@example.org') {
      return {
        status: 200,
        body: {
          name: 'spaces/DM1',
          spaceType: 'DIRECT_MESSAGE',
          singleUserBotDm: false,
          lastActiveTime: '2026-12-03T08:00:00Z',
        },
      };
    }
    if (query.name === 'users/denied@example.org') {
      return {
        status: 403,
        body: { error: { code: 403, message: 'Permission denied (stand-in).', status: 'PERMISSION_DENIED' } },
      };
    }
    return {
      status: 404,
      body: { error: { code: 404, message: 'Direct message not found (stand-in).', status: 'NOT_FOUND' } },
    };
  }
  const members = /^\/v1\/(spaces\/[^/]+)\/members$/.exec(path);
  if (members) {
    if (query.filter !== HUMANS || query.pageSize !== '1000') {
      return { status: 400, body: { error: { code: 400, message: 'unexpected membership request' } } };
    }
    const pages: Record<string, unknown> = {
      // Two pages: sam on the first, kim on the second, so the scan must follow the token.
      'spaces/G1|': { memberships: [human('sam@example.org'), human(undefined)], nextPageToken: 'g1-page-2' },
      'spaces/G1|g1-page-2': {
        memberships: [human('kim@example.org'), human('lee@example.org')],
        nextPageToken: 'g1-page-3',
      },
      // kim is only invited here, so this group chat must not match.
      'spaces/G2|': { memberships: [human('sam@example.org'), human('kim@example.org', 'INVITED')] },
      // Mixed-case emails and an extra member: must match.
      'spaces/G3|': {
        memberships: [human('Sam@Example.org'), human('pat@example.org'), human('KIM@example.org')],
      },
    };
    const page = pages[`${members[1]}|${query.pageToken ?? ''}`];
    return page ? { status: 200, body: page } : { status: 404, body: { error: { code: 404 } } };
  }
  return { status: 501, body: { error: { code: 501, message: `no stand-in for ${path}` } } };
}

const wire: Wire[] = [];
const http = createHttpServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://stand-in');
  const request: Wire = {
    method: req.method ?? '',
    path: decodeURIComponent(url.pathname),
    query: Object.fromEntries(url.searchParams),
  };
  wire.push(request);
  const { status, body } = answer(request);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
});

/** Bind 44418, or the next free port above it. */
async function listen(): Promise<number> {
  for (let port = 44418; port < 44438; port += 1) {
    const bound = await new Promise<boolean>((resolve) => {
      http.once('error', () => resolve(false));
      http.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (bound) return port;
  }
  throw new Error('no free port');
}

const failures: string[] = [];
/** JSON with object keys sorted, so two queries compare by content and not by the order the client wrote them. */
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

console.log(`# stand-in Chat API on 127.0.0.1:${port}; no Google host is contacted and no credential is loaded\n`);

// ---- tools/list -------------------------------------------------------------
const { tools } = await client.listTools();
const definition = tools.find((tool) => tool.name === 'search_conversations');
console.log('## tools/list');
check('search_conversations is served', definition !== undefined, true);
check('tool count served by the Chat definition', tools.length, 9);
const definitionPath = process.argv[2];
if (definitionPath) {
  writeFileSync(definitionPath, `${JSON.stringify(definition, null, 2)}\n`);
  console.log(`  wrote the served definition to ${definitionPath.split('/').pop()}`);
}

// ---- tools/call -------------------------------------------------------------
type Outcome = { isError: boolean; structured: unknown; text: string; requests: Wire[] };
const everyRequest: Wire[] = [];
async function call(title: string, args: Record<string, unknown>): Promise<Outcome> {
  wire.length = 0;
  const result = await client.callTool({ name: 'search_conversations', arguments: args });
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
  console.log(`  arguments: ${JSON.stringify(args)}`);
  if (requests.length === 0) console.log('  http: (no request)');
  for (const request of requests) {
    console.log(`  http: ${request.method} ${request.path} ${canonical(request.query)}`);
  }
  console.log(
    outcome.isError ? `  error: ${outcome.text}` : `  result: ${JSON.stringify(outcome.structured)}`,
  );
  return outcome;
}
const get = (path: string, query: Record<string, string>): Wire => ({ method: 'GET', path, query });
const ids = (outcome: Outcome) =>
  (outcome.structured as { conversations: { conversationId?: string }[] }).conversations.map(
    (conversation) => conversation.conversationId,
  );
const token = (outcome: Outcome) => (outcome.structured as { nextPageToken?: string }).nextPageToken;

let out = await call('named spaces, no arguments', {});
check('one spaces.list for SPACE at the default page size', out.requests, [
  get('/v1/spaces', { filter: NAMED, pageSize: '20' }),
]);
check('every named space on the page', ids(out), ['spaces/AAA', 'spaces/BBB', 'spaces/CCC']);
check('projection under the hosted names, createTime not leaked', (out.structured as { conversations: unknown[] }).conversations[0], {
  conversationId: 'spaces/AAA',
  displayName: 'Q4 Launch Team',
  conversationType: 'NAMED_SPACE',
  lastActiveTimestamp: '2026-12-01T10:00:00Z',
});
check("Google's token returned unchanged", token(out), 'named-page-2');

out = await call('named spaces, interior case-insensitive match', { spaceNameQuery: 'LAUNCH' });
check('the query is not sent to Google', out.requests, [get('/v1/spaces', { filter: NAMED, pageSize: '20' })]);
check('interior and case-insensitive matches only', ids(out), ['spaces/AAA', 'spaces/CCC']);

out = await call('named spaces, second page', { spaceNameQuery: 'LAUNCH', pageToken: 'named-page-2' });
check('the token goes to Google as given', out.requests, [
  get('/v1/spaces', { filter: NAMED, pageSize: '20', pageToken: 'named-page-2' }),
]);
check('second page match', ids(out), ['spaces/DDD']);
check('no token on the last page', token(out), undefined);

out = await call('named spaces, a page the filter empties still continues', { spaceNameQuery: 'zzz' });
check('empty page', ids(out), []);
check('continuation token survives the empty page', token(out), 'named-page-2');

out = await call('page size above the maximum', { pageSize: 5000 });
check('capped at 1000 on the wire', out.requests[0]?.query.pageSize, '1000');
out = await call('page size zero', { pageSize: 0 });
check('zero becomes the default 20', out.requests[0]?.query.pageSize, '20');

out = await call('one participant: direct message hit', { participants: ['Sam@Example.org'] });
check('one findDirectMessage by lowercased email alias, nothing else', out.requests, [
  get('/v1/spaces:findDirectMessage', { name: 'users/sam@example.org' }),
]);
check('the direct message, with no display name', out.structured, {
  conversations: [
    {
      conversationId: 'spaces/DM1',
      conversationType: 'DIRECT_MESSAGE',
      lastActiveTimestamp: '2026-12-03T08:00:00Z',
    },
  ],
});

out = await call('one participant: HTTP 404 from the real client is a miss, not an error', {
  participants: ['nobody@example.org'],
});
check('exactly one request, no fallback listing', out.requests, [
  get('/v1/spaces:findDirectMessage', { name: 'users/nobody@example.org' }),
]);
check('not an error', out.isError, false);
check('empty result', out.structured, { conversations: [] });

out = await call('one participant: HTTP 403 propagates', { participants: ['denied@example.org'] });
check('exactly one request', out.requests.length, 1);
check('surfaced as an error', out.isError, true);

out = await call('one participant with a name query that the stored name cannot match', {
  participants: ['sam@example.org'],
  spaceNameQuery: 'sam',
});
check('direct message filtered out by its empty stored name', out.structured, { conversations: [] });

out = await call('several participants: group chats holding all of them', {
  participants: ['sam@example.org', 'KIM@example.org'],
});
check('GROUP_CHAT listing, then HUMAN membership pages, in order', out.requests, [
  get('/v1/spaces', { filter: GROUPS, pageSize: '20' }),
  get('/v1/spaces/G1/members', { filter: HUMANS, pageSize: '1000' }),
  get('/v1/spaces/G1/members', { filter: HUMANS, pageSize: '1000', pageToken: 'g1-page-2' }),
  get('/v1/spaces/G2/members', { filter: HUMANS, pageSize: '1000' }),
  get('/v1/spaces/G3/members', { filter: HUMANS, pageSize: '1000' }),
]);
check('G1 (found across two pages) and G3 (extras, mixed case); G2 (kim only invited) excluded', ids(out), [
  'spaces/G1',
  'spaces/G3',
]);
check('G1 membership paging stopped once both were seen (g1-page-3 never requested)',
  out.requests.some((request) => request.query.pageToken === 'g1-page-3'), false);
check("Google's listing token returned", token(out), 'group-page-2');

out = await call('several participants with a name query', {
  participants: ['sam@example.org', 'kim@example.org'],
  spaceNameQuery: 'budget',
});
check('membership is read only for the group chat whose name passes', out.requests, [
  get('/v1/spaces', { filter: GROUPS, pageSize: '20' }),
  get('/v1/spaces/G2/members', { filter: HUMANS, pageSize: '1000' }),
]);
check('no match (kim is only invited to it)', ids(out), []);

const refusals: [string, Record<string, unknown>, string][] = [
  ['discoverableSpaces alone', { discoverableSpaces: true }, 'discoverableSpaces is not supported'],
  ['pendingInvites alone', { pendingInvites: true }, 'pendingInvites is not supported'],
  ['both development modes', { discoverableSpaces: true, pendingInvites: true }, 'mutually exclusive'],
  ['discoverableSpaces with participants', { discoverableSpaces: true, participants: ['sam@example.org'] }, 'discoverableSpaces and participants are mutually exclusive'],
  ['pendingInvites with participants', { pendingInvites: true, participants: ['sam@example.org'] }, 'pendingInvites and participants are mutually exclusive'],
  ['a participant that is not one email address', { participants: ['users/123'] }, 'Each participants entry must be a single email address.'],
  ['a page token with one participant', { participants: ['sam@example.org'], pageToken: 'x' }, 'pageToken is not valid with a single participant'],
  ['an unknown input key', { query: 'launch' }, 'Invalid arguments for search_conversations'],
  ['a wrongly typed field', { participants: 'sam@example.org' }, 'Invalid arguments for search_conversations'],
];
for (const [title, args, expected] of refusals) {
  out = await call(`refusal: ${title}`, args);
  check('refused', out.isError, true);
  check(`message names the reason ("${expected}")`, out.text.includes(expected), true);
  check('no request reached the stand-in', out.requests, []);
}

console.log('\n## across every request in this run');
const paths = [...new Set(everyRequest.map((request) => request.path.replace(/G\d/, '{space}')))].sort();
check('only spaces.list, spaces.findDirectMessage, and spaces.members.list were called', paths, [
  '/v1/spaces',
  '/v1/spaces/{space}/members',
  '/v1/spaces:findDirectMessage',
]);
const keys = [...new Set(everyRequest.flatMap((request) => Object.keys(request.query)))].sort();
check('query keys ever sent (no useAdminAccess, showInvited, or showGroups)', keys, [
  'filter',
  'name',
  'pageSize',
  'pageToken',
]);
check('every request was a GET', [...new Set(everyRequest.map((request) => request.method))], ['GET']);
console.log(`  requests observed: ${everyRequest.length}`);

await client.close();
await mcp.close();
await new Promise<void>((resolve) => http.close(() => resolve()));

console.log(`\n# ${failures.length === 0 ? 'ALL CHECKS PASSED' : `${failures.length} CHECK(S) FAILED`}`);
process.exit(failures.length === 0 ? 0 : 1);
