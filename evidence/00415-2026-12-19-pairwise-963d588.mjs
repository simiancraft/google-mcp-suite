#!/usr/bin/env node
// Pairwise live pass for list_acl_rules: every rule and the calendar it sits on
// are created by this pass and removed by this pass, so the account ends as found.
//
//   node pairwise.mjs <path to built dist> <account>
//
// Tool calls go through the built Calendar server over stdio (newline-delimited
// JSON-RPC, no SDK). One probe at the end calls the built handler directly,
// skipping the input schema, to observe how Google itself answers
// syncToken + showDeleted=false on a delta that is not empty.
// Addresses (calendar IDs included) and tokens are redacted before printing.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [dist, account] = process.argv.slice(2);
const env = { ...process.env, GOOGLE_MCP_ACCOUNT: account };
const child = spawn('node', [path.join(dist, 'calendar/index.js')], { env, stdio: ['pipe', 'pipe', 'inherit'] });
const pending = new Map();
let buffer = '';
child.stdout.on('data', (chunk) => {
  buffer += chunk;
  for (let nl = buffer.indexOf('\n'); nl !== -1; nl = buffer.indexOf('\n')) {
    const line = buffer.slice(0, nl);
    buffer = buffer.slice(nl + 1);
    if (!line.trim()) continue;
    const message = JSON.parse(line);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  }
});
let nextId = 1;
function request(method, params) {
  const id = nextId++;
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  return new Promise((resolve) => pending.set(id, resolve));
}

const tokenTag = (token) =>
  `<token len=${token.length} sha256=${createHash('sha256').update(token).digest('hex').slice(0, 12)}>`;
// A secondary calendar's ID is an address at group.calendar.google.com; it and the
// account's own address are replaced with different tags so the two can be told apart.
const scrubText = (text) =>
  String(text).replace(/[\w.+-]+(@|%40)[\w.-]+\.\w+/g, (address) =>
    /group\.calendar\.google\.com$/.test(address) ? '<calendar-address>' : '<account-address>',
  );
function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        /synctoken|pagetoken/i.test(key) && typeof inner === 'string' ? tokenTag(inner) : redact(inner),
      ]),
    );
  }
  return typeof value === 'string' ? scrubText(value) : value;
}
const show = (label, value) => console.log(`${label}\n${JSON.stringify(redact(value), null, 2)}\n`);

async function call(name, args, pick = (content) => content) {
  show(`>>> tools/call ${name}`, args);
  const { result } = await request('tools/call', { name, arguments: args });
  const isError = result.isError ?? false;
  show('<<<', isError ? { isError, text: result.content[0].text } : { isError, structuredContent: pick(result.structuredContent) });
  return result;
}
const step = (text) => console.log(`\n===== ${text} =====\n`);

await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'pairwise-proof', version: '0' } });
child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

const load = (file) => import(pathToFileURL(path.join(dist, file)).href);
const { service } = await load('calendar/service.js');
const { handler } = await load('calendar/methods/list_acl_rules/handler.js');
const client = await service.client(account);
const marker = 'proof-415';
async function inventory(label) {
  const { data } = await client.calendarList.list({ showHidden: true, maxResults: 250 });
  const items = data.items ?? [];
  console.log(`${label}: calendarList.list {showHidden: true} -> ${items.length} calendars, ${items.filter((entry) => (entry.summary ?? '').includes(marker)).length} with "${marker}" in the summary\n`);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

step('0. The account before the pass (read directly, outside the server)');
await inventory('before');

let calendarId;
try {
  step('1. Create a temporary secondary calendar (the antecedent)');
  const created = await call('create_calendar', { summary: 'proof-415 temporary calendar (safe to delete)' }, (c) => ({ id: c.id, summary: c.summary }));
  calendarId = created.structuredContent.id;

  step('2. Full read of the new calendar: one owner rule and a checkpoint');
  const full = await call('list_acl_rules', { calendarId });
  const t0 = full.structuredContent.nextSyncToken;

  step('3. Add two rules: the public scope and the reserved domain example.com, both freeBusyReader, no notifications');
  await call('add_acl_rule', { calendarId, role: 'freeBusyReader', scope: { type: 'default' }, sendNotifications: false });
  const domain = await call('add_acl_rule', { calendarId, role: 'freeBusyReader', scope: { type: 'domain', value: 'example.com' }, sendNotifications: false });
  const added = ['default', ...(domain.isError ? [] : ['domain:example.com'])];

  step('4. Delta from the step 2 checkpoint, one rule per page: the token stays while pageToken advances');
  let page = await call('list_acl_rules', { calendarId, syncToken: t0, maxResults: 1 });
  let t1 = page.structuredContent.nextSyncToken;
  while (page.structuredContent.nextPageToken) {
    page = await call('list_acl_rules', { calendarId, syncToken: t0, maxResults: 1, pageToken: page.structuredContent.nextPageToken });
    t1 = page.structuredContent.nextSyncToken;
  }

  step('5. Full read, one rule per page: only the last page carries a checkpoint');
  page = await call('list_acl_rules', { calendarId, maxResults: 1 });
  while (page.structuredContent.nextPageToken) {
    page = await call('list_acl_rules', { calendarId, maxResults: 1, pageToken: page.structuredContent.nextPageToken });
  }

  step('6. Revoke the rules this pass added');
  for (const ruleId of added) await call('delete_acl_rule', { calendarId, ruleId });

  step('7. Delta from the step 4 checkpoint: the revoked rules arrive with the role none');
  await call('list_acl_rules', { calendarId, syncToken: t1 });
  step('7b. The same delta with showDeleted true');
  await call('list_acl_rules', { calendarId, syncToken: t1, showDeleted: true });
  step('7c. The same delta with showDeleted false: refused by the input schema, no request sent');
  await call('list_acl_rules', { calendarId, syncToken: t1, showDeleted: false });

  step('8. Reads without a token after the revocation: unset, explicit false, and true');
  await call('list_acl_rules', { calendarId });
  await call('list_acl_rules', { calendarId, showDeleted: false });
  await call('list_acl_rules', { calendarId, showDeleted: true });

  step('9. Input schema bypassed: the built handler sends syncToken + showDeleted=false on the non-empty delta of step 7');
  const list = client.acl.list.bind(client.acl);
  const scrubUrl = (url) => scrubText(url).replace(/syncToken=[^&]+/, 'syncToken=<token>');
  client.acl.list = async (params) => {
    try {
      const response = await list(params);
      console.log(`request: GET ${scrubUrl(response.config.url)}  ->  HTTP ${response.status}`);
      return response;
    } catch (error) {
      console.log(`request: GET ${scrubUrl(error.config?.url ?? error.response?.config?.url)}  ->  HTTP ${error.code ?? error.status}`);
      throw error;
    }
  };
  try {
    show('handler result', await handler(client, { calendarId, syncToken: t1, showDeleted: false }));
  } catch (error) {
    console.log(`refused by Google: HTTP ${error.code ?? error.status}; ${scrubText(error.message)}\n`);
  }

  step('9b. Input schema bypassed again, only to see the request: a read without a token, maxResults 1, showDeleted true');
  show('handler result', await handler(client, { calendarId, maxResults: 1, showDeleted: true }));
} finally {
  if (calendarId) {
    step('10. Delete the temporary calendar, then ask for it until Google stops answering (it can lag a few seconds)');
    await call('delete_calendar', { calendarId });
    for (let attempt = 1; attempt <= 20; attempt++) {
      const got = await call('get_calendar', { calendarId }, (c) => ({ id: c.id, summary: c.summary }));
      if (got.isError) break;
      await sleep(5000);
    }
    step('11. The account after the pass (read directly, outside the server)');
    await inventory('after');
  }
  child.stdin.end();
  child.kill();
}
