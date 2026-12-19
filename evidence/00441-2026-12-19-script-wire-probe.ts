// Wire probe for the Chat notification-settings tools.
//
// Drives the real MCP server (createServer over the SDK's InMemoryTransport)
// with the real @googleapis/chat client, whose HTTP requests are redirected to
// a loopback stand-in for chat.googleapis.com. Nothing leaves 127.0.0.1 and no
// Google account is involved. The stand-in's answers are invented; what this
// shows is (a) the tools/list entries as an MCP client receives them and
// (b) the exact HTTP requests each tools/call produces, or that it produces none.
//
// Run from the repository root:  bun run <this file>
import { createServer as createHttpServer } from 'node:http';

const root = process.env['REPO_ROOT'] ?? process.cwd();
const PORT = Number(process.env['PROBE_PORT'] ?? 44417);

const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { InMemoryTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js`);
const { chat_v1 } = await import(`${root}/node_modules/@googleapis/chat/build/index.js`);
const { OAuth2Client } = await import(`${root}/node_modules/google-auth-library/build/src/index.js`);
const { createServer } = await import(`${root}/src/lib/server.ts`);
const { service } = await import(`${root}/src/chat/service.ts`);

type Seen = { method: string; path: string; body: unknown };
const seen: Seen[] = [];
// The stand-in keeps one setting and applies a PATCH the way a field mask reads:
// only the fields named in updateMask are taken from the body.
const state: Record<string, string> = { notificationSetting: 'ALL', muteSetting: 'UNMUTED' };
const maskToField: Record<string, string> = {
  notification_setting: 'notificationSetting',
  mute_setting: 'muteSetting',
};

const http = createHttpServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    const body = raw ? JSON.parse(raw) : undefined;
    seen.push({ method: req.method ?? '', path: req.url ?? '', body });
    const url = new URL(req.url ?? '', 'http://stub');
    if (req.method === 'PATCH') {
      for (const path of (url.searchParams.get('updateMask') ?? '').split(',')) {
        const field = maskToField[path];
        if (field && body?.[field] !== undefined) state[field] = body[field];
      }
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ name: decodeURIComponent(url.pathname).replace(/^\/v1\//, ''), ...state }));
  });
});
await new Promise<void>((resolve) => http.listen(PORT, '127.0.0.1', resolve));

const auth = new OAuth2Client();
auth.setCredentials({ access_token: 'stub-token' });
const chat = new chat_v1.Chat({
  auth,
  fetchImplementation: (input: unknown, init: RequestInit) => {
    const url = new URL(String(input));
    return fetch(`http://127.0.0.1:${PORT}${url.pathname}${url.search}`, init);
  },
});

const mcpServer = await createServer({ ...service, client: async () => chat }, 'probe');
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
await mcpServer.connect(serverTransport);
const mcp = new Client({ name: 'wire-probe', version: '0' });
await mcp.connect(clientTransport);

const out: Record<string, unknown> = {};
const list = await mcp.listTools();
out['tools/list: total tools served by the chat definition'] = list.tools.length;
out['tools/list: the two entries under proof'] = list.tools.filter((t: { name: string }) =>
  ['get_notification_settings', 'update_notification_settings'].includes(t.name),
);

const cases: Array<[string, string, Record<string, unknown>]> = [
  ['get: space mode', 'get_notification_settings', { conversationId: 'spaces/AAAA' }],
  ['get: thread mode (threadId alone)', 'get_notification_settings', { threadId: 'spaces/AAAA/threads/T1' }],
  ['get: thread mode (threadId with conversationId)', 'get_notification_settings', { conversationId: 'spaces/AAAA', threadId: 'spaces/AAAA/threads/T1' }],
  ['get: no conversationId', 'get_notification_settings', {}],
  ['get: malformed conversationId', 'get_notification_settings', { conversationId: 'AAAA' }],
  ['get: unknown input key', 'get_notification_settings', { conversationId: 'spaces/AAAA', followState: 'FOLLOWED' }],
  ['update: frequency only', 'update_notification_settings', { conversationId: 'spaces/AAAA', notificationSetting: 'OFF' }],
  ['update: mute only', 'update_notification_settings', { conversationId: 'spaces/AAAA', muteSetting: 'MUTED' }],
  ['update: both settings', 'update_notification_settings', { conversationId: 'spaces/AAAA', notificationSetting: 'FOR_YOU', muteSetting: 'UNMUTED' }],
  ['update: nothing to set', 'update_notification_settings', { conversationId: 'spaces/AAAA' }],
  ['update: thread mode (threadId with followState)', 'update_notification_settings', { threadId: 'spaces/AAAA/threads/T1', followState: 'FOLLOWED' }],
  ['update: mixed modes', 'update_notification_settings', { conversationId: 'spaces/AAAA', muteSetting: 'MUTED', threadId: 'spaces/AAAA/threads/T1', followState: 'FOLLOWED' }],
  ['update: no conversationId', 'update_notification_settings', { muteSetting: 'MUTED' }],
  ['update: unspecified enum value', 'update_notification_settings', { conversationId: 'spaces/AAAA', notificationSetting: 'NOTIFICATION_SETTING_UNSPECIFIED' }],
];

const calls: unknown[] = [];
for (const [label, name, args] of cases) {
  const before = seen.length;
  const res = await mcp.callTool({ name, arguments: args });
  calls.push({
    case: label,
    'tools/call': { name, arguments: args },
    isError: res.isError === true,
    structuredContent: res.structuredContent,
    errorText: res.isError ? res.content?.[0]?.text : undefined,
    httpRequestsSent: seen.slice(before),
  });
}
out['tools/call'] = calls;
out['http requests in total'] = seen.length;

await mcp.close();
await new Promise<void>((resolve) => http.close(() => resolve()));
console.log(JSON.stringify(out, null, 2));
