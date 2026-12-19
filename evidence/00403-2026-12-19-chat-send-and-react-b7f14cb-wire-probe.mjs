// Wire-level probe for the Chat send_message and add_reaction tools.
// Usage: bun wire-probe.mjs <repo-root>   (after `bun install --frozen-lockfile && bun run build`)
// Drives the built service definition (dist/chat/service.js) through the suite's own
// createServer over the MCP SDK's in-memory transport, with a recording stub in place of
// the Google client. Nothing here touches the network or a Google account.
// Sections 7 to 10 exercise the all-users mention guard in src/chat/lib/send.ts.
import { resolve } from 'node:path';

const root = resolve(process.argv[2] ?? '.');
const sdk = `${root}/node_modules/@modelcontextprotocol/sdk/dist/esm`;
const { Client } = await import(`${sdk}/client/index.js`);
const { InMemoryTransport } = await import(`${sdk}/inMemory.js`);
const { createServer } = await import(`${root}/dist/lib/server.js`);
const { service } = await import(`${root}/dist/chat/service.js`);

const out = [];
const say = (line = '') => out.push(line);
const json = (value) => JSON.stringify(value, null, 2);

function recorder({ sendData = {}, fail } = {}) {
  const calls = [];
  const run = (method, data) => async (params) => {
    calls.push({ method, params });
    if (fail) throw new Error(fail);
    return { data };
  };
  const chat = {
    spaces: {
      messages: {
        create: run('spaces.messages.create', sendData),
        reactions: { create: run('spaces.messages.reactions.create', {}) },
      },
    },
  };
  return { chat, calls };
}

async function connect(clients) {
  const queue = [...clients];
  const last = clients[clients.length - 1];
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const mcp = await createServer({ ...service, client: async () => queue.shift() ?? last }, 'probe');
  await mcp.connect(serverTransport);
  const client = new Client({ name: 'wire-probe', version: '0' });
  await client.connect(clientTransport);
  return client;
}

async function scenario(title, name, args, options) {
  const { chat, calls } = recorder(options);
  const client = await connect([chat]);
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  say(`### ${title}`);
  say(`tools/call ${name} ${JSON.stringify(args)}`);
  say(`Google calls (${calls.length}): ${calls.length ? json(calls) : '[]'}`);
  if (result.isError) say(`isError: true; text: ${result.content[0].text}`);
  else say(`structuredContent: ${json(result.structuredContent)}`);
  say();
  return { calls, result };
}

// 1. tools/list: what an MCP client sees.
say('## 1. tools/list');
{
  const client = await connect([recorder().chat]);
  const { tools } = await client.listTools();
  await client.close();
  say(`tool names: ${JSON.stringify(tools.map((tool) => tool.name))}`);
  for (const name of ['send_message', 'add_reaction']) {
    const tool = tools.find((candidate) => candidate.name === name);
    say(`### ${name}`);
    say(json(tool));
    say();
  }
}

// 2. send_message: exact Google parameters.
say('## 2. send_message');
const created = {
  name: 'spaces/ABC/messages/M',
  thread: { name: 'spaces/ABC/threads/NEW' },
  text: 'Build passed',
  formattedText: 'Build **passed**',
  sender: { name: 'users/1', displayName: 'Ada', email: 'ada@example.com', type: 'HUMAN' },
  createTime: '2026-12-19T00:00:00Z',
  threadReply: false,
};
const base = { conversationId: 'spaces/ABC', messageText: 'Build **passed**' };
await scenario('new thread', 'send_message', base, { sendData: created });
await scenario(
  'reply in a named thread',
  'send_message',
  { ...base, threadId: 'spaces/ABC/threads/T' },
  { sendData: { ...created, thread: { name: 'spaces/ABC/threads/T' }, threadReply: true } },
);
await scenario('inline citation and footer source', 'send_message', {
  conversationId: 'spaces/ABC',
  messageText: 'A <chat-citation data-id="c_1">claim</chat-citation>',
  inlineCitations: [
    {
      id: 'c_1',
      citedSources: [
        {
          title: 'Full',
          url: 'https://example.com/full',
          snippet: 'An excerpt',
          imageUrl: 'https://example.com/full.png',
          footer: 'example.com',
        },
      ],
    },
  ],
  footerCitedSources: [{ title: 'Bare', url: 'http://example.com/bare' }],
});
await scenario('sparse Google response', 'send_message', base, { sendData: {} });

say('## 3. send_message refusals (expect zero Google calls each)');
const eleven = Array.from({ length: 11 }, (_, i) => `<chat-user data-user="users/${i + 1}">`).join(' ');
const refusals = [
  ['destination is not spaces/{space}', { conversationId: 'spaces/ABC/messages/M', messageText: 'x' }],
  ['destination carries a query string', { conversationId: 'spaces/ABC?requestId=1', messageText: 'x' }],
  ['thread belongs to another space', { ...base, threadId: 'spaces/OTHER/threads/T' }],
  ['cards given', { ...base, cards: [{ name: 'card' }] }],
  ['legacy mention of all users', { conversationId: 'spaces/ABC', messageText: 'Heads up <users/all>' }],
  ['chat-user mention of all users', { conversationId: 'spaces/ABC', messageText: '<chat-user data-user="users/all">' }],
  ['eleven mentions', { conversationId: 'spaces/ABC', messageText: eleven }],
  ['unknown input key (requestId)', { ...base, requestId: 'x' }],
  ['empty messageText', { conversationId: 'spaces/ABC', messageText: '' }],
];
let refusedWithCalls = 0;
for (const [title, args] of refusals) {
  const { calls, result } = await scenario(title, 'send_message', args);
  if (calls.length !== 0 || !result.isError) refusedWithCalls += 1;
}
say(`refusals that reached Google or did not error: ${refusedWithCalls} of ${refusals.length}`);
say();

say('## 4. send_message replay semantics');
{
  const { chat, calls } = recorder({ sendData: created });
  const client = await connect([chat]);
  await client.callTool({ name: 'send_message', arguments: base });
  await client.callTool({ name: 'send_message', arguments: base });
  await client.close();
  say(`same call twice -> spaces.messages.create calls: ${calls.length}`);
  say(`requestId present in any call: ${calls.some(({ params }) => 'requestId' in params)}`);
  say();
}
await scenario('Google failure propagates after one attempt', 'send_message', base, { fail: 'NOT_FOUND' });

say('## 5. add_reaction');
await scenario('reaction on a message', 'add_reaction', { messageId: 'spaces/ABC/messages/M-1.M_2', emoji: '👍' });
await scenario('message id is a thread name', 'add_reaction', { messageId: 'spaces/ABC/threads/T', emoji: '👍' });
await scenario('message id carries a query string', 'add_reaction', { messageId: 'spaces/ABC/messages/M?x=1', emoji: '👍' });
await scenario('Google failure propagates after one attempt', 'add_reaction', { messageId: 'spaces/ABC/messages/M', emoji: '👍' }, { fail: 'ALREADY_EXISTS' });

say('## 6. server replay rule after stale credentials (invalid_grant)');
{
  const stale = async () => {
    throw Object.assign(new Error('invalid_grant'), { response: { data: { error: 'invalid_grant' } } });
  };
  const staleClient = { spaces: { messages: { create: stale, reactions: { create: stale } } } };
  for (const [name, args] of [
    ['send_message', base],
    ['add_reaction', { messageId: 'spaces/ABC/messages/M', emoji: '👍' }],
  ]) {
    const healed = recorder();
    const client = await connect([staleClient, healed.chat]);
    const result = await client.callTool({ name, arguments: args });
    await client.close();
    say(`### ${name}: first client throws invalid_grant, rebuilt client records`);
    say(`calls reaching the rebuilt client: ${healed.calls.length}`);
    say(result.isError ? `isError: true; text: ${result.content[0].text}` : `structuredContent: ${json(result.structuredContent)}`);
    say();
  }
}

say('## 7. The all-users guard: refused inputs (expect zero Google calls and the all-users error each)');
const everyone = 'messageText must not mention all users';
const refusedTexts = [
  'Heads up <users/all>',
  'Heads up <chat-user data-user="users/all">',
  '<CHAT-USER data-user="USERS/ALL" />',
  "<chat-user data-user='users/all'/>",
  '<chat-user data-user="users/allison@example.com"> and <chat-user data-user="users/all">',
  'Heads up @all',
  '@All: the build passed.',
  'Thanks (@all)',
  'Ping @all.',
  'Line one\n@all line two',
];
let guardMisses = 0;
for (const text of refusedTexts) {
  const { calls, result } = await scenario(JSON.stringify(text), 'send_message', { conversationId: 'spaces/ABC', messageText: text });
  if (calls.length !== 0 || !result.isError || !result.content[0].text.includes(everyone)) guardMisses += 1;
}
say(`inputs that reached Google or failed with another error: ${guardMisses} of ${refusedTexts.length}`);
say();

say('## 8. The all-users guard: longer names that only begin with "all" (expect one Google call each, text unchanged)');
const sentTexts = [
  'Hi <chat-user data-user="users/allison@example.com">',
  'Hi <chat-user data-user="users/all.hands@example.com" />',
  'Hi <chat-user data-user="users/all-staff@example.com" />',
  'Hi <chat-user data-user="users/all+ops@example.com" />',
  'Hi <chat-user data-user="users/all@example.com" />',
  'Hi <chat-user data-email="all@example.com" />',
  'Hi <chat-user data-user="users/1234567890" />',
  'Hi <users/allison@example.com>',
  'Ask @allison or @all-hands',
  'Write to me@all.example',
];
let wronglyRefused = 0;
for (const text of sentTexts) {
  const { calls, result } = await scenario(JSON.stringify(text), 'send_message', { conversationId: 'spaces/ABC', messageText: text });
  if (result.isError || calls.length !== 1 || calls[0].params.requestBody.text !== text) wronglyRefused += 1;
}
say(`inputs refused or sent with altered text: ${wronglyRefused} of ${sentTexts.length}`);
say();

say('## 9. Edges of the all-users guard (observations; no requirement is asserted for these)');
for (const text of [
  'He typed "@all" by mistake',
  'Run `npm install @all/pkg`',
  'The handle `@all` is reserved',
  'Hi <chat-user data-user="users/all." />',
  '@@all',
  'Hi <users/all >',
  'Hi @all-',
  'Hi ＠all',
]) {
  await scenario(JSON.stringify(text), 'send_message', { conversationId: 'spaces/ABC', messageText: text });
}

say('## 10. Cost of the guard on adversarial text (observation; wall-clock, one run each)');
{
  const { assertMentions } = await import(`${root}/dist/chat/lib/send.js`);
  for (const [label, text] of [
    ['32,000 characters of "<chat-user " repeated (no closing bracket)', '<chat-user '.repeat(2910).slice(0, 32000)],
    ['32,000 characters of "@al" repeated', '@al'.repeat(10667).slice(0, 32000)],
    ['1,000,000 characters of "<chat-user " repeated (no closing bracket)', '<chat-user '.repeat(90910).slice(0, 1000000)],
  ]) {
    const started = performance.now();
    let outcome = 'passed the guard';
    try {
      assertMentions(text);
    } catch (error) {
      outcome = `refused: ${error.message}`;
    }
    say(`${label}: ${outcome}; ${Math.round(performance.now() - started)} ms`);
  }
  say();
}

console.log(out.join('\n'));
