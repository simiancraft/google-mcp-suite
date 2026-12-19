#!/usr/bin/env node
// Calls the built handler directly, skipping the input schema, to observe how
// Google itself answers the two requests the schema or the docs speak about.
// Read-only: three acl.list calls on the account's primary calendar.
//
//   node google-direct.mjs <path to built dist> <account>
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [dist, account] = process.argv.slice(2);
const load = (file) => import(pathToFileURL(path.join(dist, file)).href);
const { service } = await load('calendar/service.js');
const { handler } = await load('calendar/methods/list_acl_rules/handler.js');
const client = await service.client(account);

// Record what actually leaves for Google: the params the handler passes to
// acl.list, and the query string of the request the library built from them.
const list = client.acl.list.bind(client.acl);
const scrub = (text) =>
  String(text)
    .replace(/[\w.+-]+(@|%40)[\w.-]+\.\w+/g, '<address>')
    .replace(/syncToken=[^&]+/, 'syncToken=<token>');
client.acl.list = async (params) => {
  const shown = { ...params, ...(params.syncToken && params.syncToken !== 'not-a-real-sync-token' ? { syncToken: '<token>' } : {}) };
  console.log(`  params passed to acl.list: ${JSON.stringify(shown)}`);
  try {
    const response = await list(params);
    console.log(`  request: GET ${scrub(response.config.url)}  ->  HTTP ${response.status}`);
    return response;
  } catch (error) {
    console.log(`  request: GET ${scrub(error.config?.url ?? error.response?.config?.url)}  ->  HTTP ${error.code ?? error.status}`);
    throw error;
  }
};

async function attempt(label, args) {
  console.log(label);
  try {
    const result = await handler(client, args);
    console.log(`  accepted: ${result.rules.length} rules, nextSyncToken ${result.nextSyncToken ? 'present' : 'absent'}\n`);
    return result;
  } catch (error) {
    console.log(`  refused by Google: HTTP ${error.code ?? error.status}; ${String(error.message).replace(/[\w.+-]+@[\w.-]+\.\w+/g, '<address>')}\n`);
    return undefined;
  }
}

const full = await attempt('acl.list {calendarId: primary}', {});
await attempt('acl.list {calendarId: primary, syncToken: <token from the read above>, showDeleted: false}   (schema bypassed)', {
  syncToken: full.nextSyncToken,
  showDeleted: false,
});
await attempt('acl.list {calendarId: primary, syncToken: "not-a-real-sync-token"}', {
  syncToken: 'not-a-real-sync-token',
});
