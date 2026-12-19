// Runs the built mark_as_read and mark_as_unread handlers through the real @googleapis/chat
// client, with its rootUrl pointed at a local fake of the Chat REST API, and prints every HTTP
// request the client actually sent. Run from the checkout root after `bun run build`: node <this script> <port>
// Nothing here reaches Google: the client has a fake access token and a loopback rootUrl.
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const port = Number(process.argv[2]);
const require = createRequire(path.resolve('package.json'));
const { chat, auth } = require('@googleapis/chat');
const load = (file) => import(pathToFileURL(path.resolve(file)).href);
const { handler: markAsRead } = await load('dist/chat/tools/mark_as_read/handler.js');
const { handler: markAsUnread } = await load('dist/chat/tools/mark_as_unread/handler.js');

// The fake account state: one current read boundary for every read state, and per-space
// behavior for the newest-message listing.
const CURRENT = '2026-03-04T05:06:07Z';
const NEWEST = '2026-03-04T05:06:07.123456789Z';
const BEFORE_RANGE = '0001-01-01T00:00:00+01:00';
let log = [];
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    const url = new URL(req.url, 'http://fake');
    log.push({
      method: req.method,
      path: decodeURIComponent(url.pathname),
      query: Object.fromEntries(url.searchParams),
      ...(body ? { body: JSON.parse(body) } : {}),
    });
    const send = (status, json) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(json));
    };
    const name = decodeURIComponent(url.pathname).replace(/^\/v1\//, '');
    if (name.includes('DENIED')) {
      return send(403, { error: { code: 403, message: 'The caller does not have permission', status: 'PERMISSION_DENIED' } });
    }
    if (req.method === 'GET' && name.endsWith('/messages')) {
      return send(200, name.includes('EMPTY') ? {} : { messages: [{ name: `${name}/M1`, createTime: NEWEST, text: 'newest' }], nextPageToken: 'more' });
    }
    // A read state Google would never return, to show the handler refuses it without a write:
    // OUTOFRANGE reports an instant before 0001-01-01T00:00:00Z, NOSTATE reports no lastReadTime.
    if (req.method === 'GET' && name.includes('OUTOFRANGE')) return send(200, { name, lastReadTime: BEFORE_RANGE });
    if (req.method === 'GET' && name.includes('NOSTATE')) return send(200, { name });
    if (req.method === 'GET') return send(200, { name, lastReadTime: CURRENT });
    return send(200, { name, lastReadTime: JSON.parse(body).lastReadTime });
  });
});
await new Promise((resolve) => fake.listen(port, '127.0.0.1', resolve));

const oauth = new auth.OAuth2();
oauth.setCredentials({ access_token: 'fake' });
const client = chat({ version: 'v1', auth: oauth, rootUrl: `http://127.0.0.1:${port}/` });

const scenarios = [
  ['mark_as_read: one conversation, then a thread that works, a thread with no listable message, and a thread Google denies', markAsRead, {
    conversationIds: ['spaces/ABC'],
    threadIds: ['spaces/ABC/threads/T1', 'spaces/EMPTY/threads/T2', 'spaces/DENIED/threads/T3'],
  }],
  ['mark_as_unread: conversation, requested one nanosecond before the current boundary (writes)', markAsUnread, {
    conversationId: 'spaces/ABC', lastReadTime: '2026-03-04T05:06:06.999999999Z',
  }],
  ['mark_as_unread: thread, requested earlier through an offset, 10:36:06+05:30 is 05:06:06Z (writes the string verbatim)', markAsUnread, {
    threadId: 'spaces/ABC/threads/T1', lastReadTime: '2026-03-04T10:36:06+05:30',
  }],
  ['mark_as_unread: conversation, requested instant equals the current boundary through an offset (no write)', markAsUnread, {
    conversationId: 'spaces/ABC', lastReadTime: '2026-03-04T10:36:07+05:30',
  }],
  ['mark_as_unread: thread, requested later than the current boundary (no write)', markAsUnread, {
    threadId: 'spaces/ABC/threads/T1', lastReadTime: '2026-03-04T05:06:07.000000001Z',
  }],
  ['mark_as_unread: conversation Google denies on the read (no write)', markAsUnread, {
    conversationId: 'spaces/DENIED', lastReadTime: '2026-03-04T05:06:06Z',
  }],
  // The Timestamp range, 0001-01-01T00:00:00Z through 9999-12-31T23:59:59.999999999Z.
  ['range: conversation, 0001-01-01T00:00:00+01:00 is one hour before the earliest instant (no request)', markAsUnread, {
    conversationId: 'spaces/ABC', lastReadTime: '0001-01-01T00:00:00+01:00',
  }],
  ['range: conversation, 9999-12-31T23:59:59-01:00 is one hour after the latest second (no request)', markAsUnread, {
    conversationId: 'spaces/ABC', lastReadTime: '9999-12-31T23:59:59-01:00',
  }],
  ['range: thread, 9999-12-31T23:59:59-01:00 (no request)', markAsUnread, {
    threadId: 'spaces/ABC/threads/T1', lastReadTime: '9999-12-31T23:59:59-01:00',
  }],
  ['range: conversation, 0000-12-31T23:59:59.999999999Z is one nanosecond before the earliest instant (no request)', markAsUnread, {
    conversationId: 'spaces/ABC', lastReadTime: '0000-12-31T23:59:59.999999999Z',
  }],
  ['range: conversation, year 0000 whose offset carries it into year 0001, 0000-12-31T23:59:59-23:59 (no request)', markAsUnread, {
    conversationId: 'spaces/ABC', lastReadTime: '0000-12-31T23:59:59-23:59',
  }],
  ['range: conversation, the earliest instant 0001-01-01T00:00:00Z (reads, then writes it verbatim)', markAsUnread, {
    conversationId: 'spaces/ABC', lastReadTime: '0001-01-01T00:00:00Z',
  }],
  ['range: conversation, the earliest instant through an offset, 0001-01-01T05:30:00+05:30 (reads, then writes it verbatim)', markAsUnread, {
    conversationId: 'spaces/ABC', lastReadTime: '0001-01-01T05:30:00+05:30',
  }],
  ['range: conversation, the latest instant 9999-12-31T23:59:59.999999999Z (reads, no write)', markAsUnread, {
    conversationId: 'spaces/ABC', lastReadTime: '9999-12-31T23:59:59.999999999Z',
  }],
  ['range: conversation whose current state is outside the range (reads, no write)', markAsUnread, {
    conversationId: 'spaces/OUTOFRANGE', lastReadTime: '2026-03-04T05:06:06Z',
  }],
  ['range: thread whose current state is outside the range (reads, no write)', markAsUnread, {
    threadId: 'spaces/OUTOFRANGE/threads/T1', lastReadTime: '2026-03-04T05:06:06Z',
  }],
  ['missing state: conversation whose current state has no lastReadTime (reads, no write)', markAsUnread, {
    conversationId: 'spaces/NOSTATE', lastReadTime: '2026-03-04T05:06:06Z',
  }],
];
const out = { fakeAccount: { currentLastReadTime: CURRENT, newestThreadMessageCreateTime: NEWEST, outOfRangeSpacesReport: BEFORE_RANGE, noStateSpacesReport: 'no lastReadTime' }, scenarios: [] };
for (const [scenario, handler, args] of scenarios) {
  log = [];
  let outcome;
  try {
    outcome = { result: await handler(client, args) };
  } catch (error) {
    outcome = { thrown: error.message };
  }
  out.scenarios.push({ scenario, arguments: args, httpRequests: log, ...outcome });
}
fake.close();
console.log(JSON.stringify(out, null, 2));
