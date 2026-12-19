// Probe for #455: what Google does to an event's reminders when one request also switches the event
// between timed and all-day. Raw Calendar API calls (events.update and events.patch) sit beside
// update_event calls over stdio, on events this probe creates on the test account and deletes.
// usage: node probe-reminders.mjs <checkout> <transcript-out>
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [, , checkout, outFile] = process.argv;
const mod = (p) => import(pathToFileURL(`${checkout}/${p}`).href);
const { Client } = await mod('node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js');
const { StdioClientTransport } = await mod('node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js');
const { calendar } = await mod('node_modules/@googleapis/calendar/build/index.js');
const { authorizedClient } = await mod('dist/auth/oauth.js');

const redactions = [];
const red = (s) =>
  redactions.reduce((acc, [a, b]) => acc.split(a).join(b), s).replace(/eid=[A-Za-z0-9_-]+/g, 'eid=[redacted]');
const log = (kind, payload) => {
  const line = red(JSON.stringify([new Date().toISOString(), kind, payload]));
  console.log(line);
  appendFileSync(outFile, `${line}\n`);
};

const TZ = 'America/Chicago';
const tag = `proof-455 probe ${new Date().toISOString()}`;
const created = [];
const shape = (e) => ({ start: e.start, end: e.end, reminders: e.reminders });
const api = calendar({ version: 'v3', auth: await authorizedClient('agents') });
const raw = async (name, method, params) => {
  try {
    const { data } = await api.events[method]({ calendarId: 'primary', sendUpdates: 'none', ...params });
    log(`raw events.${method}: ${name}`, { requestBody: params.requestBody, stored: shape(data) });
    return data;
  } catch (e) {
    log(`raw events.${method}: ${name} (refused)`, { requestBody: params.requestBody, error: String(e?.message ?? e) });
    return undefined;
  }
};
const insert = async (label, body) => {
  const e = await raw(`create ${label}`, 'insert', { requestBody: { summary: `${tag} ${label}`, ...body } });
  created.push(e.id);
  return e;
};
const timedBody = (day) => ({ start: { dateTime: `${day}T10:00:00`, timeZone: TZ }, end: { dateTime: `${day}T11:00:00`, timeZone: TZ } });
const dateBody = (start, end) => ({ start: { date: start }, end: { date: end } });
const POPUP15 = { useDefault: false, overrides: [{ method: 'popup', minutes: 15 }] };

const transport = new StdioClientTransport({
  command: 'node',
  args: [`${checkout}/dist/calendar/index.js`],
  env: { ...process.env, GOOGLE_MCP_ACCOUNT: 'agents' },
  stderr: 'pipe',
});
const client = new Client({ name: 'proof-455-probe', version: '1.0.0' });
await client.connect(transport);
await client.listTools();
const tool = async (label, input) => {
  const r = await client.callTool({ name: 'update_event', arguments: { calendarId: 'primary', notificationLevel: 'NONE', ...input } });
  const out = r.isError
    ? { refused: (r.content ?? []).map((x) => x.text).join('\n') }
    : { start: r.structuredContent.start, end: r.structuredContent.end, useDefaultReminders: r.structuredContent.useDefaultReminders, overrideReminders: r.structuredContent.overrideReminders ?? [] };
  log(`update_event: ${label}`, { input, returned: out });
};

try {
  const me = (await api.calendarList.get({ calendarId: 'primary' })).data;
  redactions.push([me.id, '[test account]']);
  log('head', { checkout, note: 'raw calls use the built auth client; update_event calls go to dist/calendar/index.js over stdio' });
  log('primary calendar defaultReminders (calendarList.get)', me.defaultReminders);

  // Raw: a form switch on an event that uses the calendar defaults.
  const F1 = await insert('F1 timed, defaults', { ...timedBody('2027-04-05'), reminders: { useDefault: true } });
  await raw('F1 full replace to all-day, reminders useDefault true', 'update', { eventId: F1.id, requestBody: { summary: F1.summary, ...dateBody('2027-04-05', '2027-04-06'), reminders: { useDefault: true } } });
  const F2 = await insert('F2 timed, defaults', { ...timedBody('2027-04-05'), reminders: { useDefault: true } });
  await raw('F2 patch to all-day, no reminders field', 'patch', { eventId: F2.id, requestBody: { start: { date: '2027-04-05', dateTime: null }, end: { date: '2027-04-06', dateTime: null } } });
  const F3 = await insert('F3 timed, popup 15', { ...timedBody('2027-04-05'), reminders: POPUP15 });
  await raw('F3 patch to all-day with reminders useDefault true and overrides []', 'patch', { eventId: F3.id, requestBody: { start: { date: '2027-04-05', dateTime: null }, end: { date: '2027-04-06', dateTime: null }, reminders: { useDefault: true, overrides: [] } } });
  await raw('F3 then patch reminders useDefault true and overrides [] alone', 'patch', { eventId: F3.id, requestBody: { reminders: { useDefault: true, overrides: [] } } });
  const F4 = await insert('F4 timed, popup 15', { ...timedBody('2027-04-05'), reminders: POPUP15 });
  await raw('F4 full replace to all-day with reminders useDefault true', 'update', { eventId: F4.id, requestBody: { summary: F4.summary, ...dateBody('2027-04-05', '2027-04-06'), reminders: { useDefault: true } } });
  const F5 = await insert('F5 all-day, defaults', { ...dateBody('2027-04-05', '2027-04-06'), reminders: { useDefault: true } });
  await raw('F5 full replace to timed, reminders useDefault true', 'update', { eventId: F5.id, requestBody: { summary: F5.summary, ...timedBody('2027-04-05'), reminders: { useDefault: true } } });
  await raw('F5 then patch reminders useDefault true and overrides [] alone', 'patch', { eventId: F5.id, requestBody: { reminders: { useDefault: true, overrides: [] } } });

  // update_event over stdio: a form switch and a reminder field in one call.
  const T1 = await insert('T1 timed, popup 15', { ...timedBody('2027-04-06'), reminders: POPUP15 });
  await tool('T1 allDay true and useDefaultReminders true in one call', { eventId: T1.id, allDay: true, startTime: '2027-04-06', endTime: '2027-04-07', useDefaultReminders: true });
  await tool('T1 then useDefaultReminders true alone', { eventId: T1.id, useDefaultReminders: true });
  const T2 = await insert('T2 timed, popup 15', { ...timedBody('2027-04-06'), reminders: POPUP15 });
  await tool('T2 allDay true and useDefaultReminders false in one call', { eventId: T2.id, allDay: true, startTime: '2027-04-06', endTime: '2027-04-07', useDefaultReminders: false });
  const T3 = await insert('T3 timed, popup 15', { ...timedBody('2027-04-06'), reminders: POPUP15 });
  await tool('T3 allDay true and overrideReminders [] in one call', { eventId: T3.id, allDay: true, startTime: '2027-04-06', endTime: '2027-04-07', overrideReminders: [] });
  const T4 = await insert('T4 timed, popup 15', { ...timedBody('2027-04-06'), reminders: POPUP15 });
  await tool('T4 allDay true and overrideReminders [popup 60] in one call', { eventId: T4.id, allDay: true, startTime: '2027-04-06', endTime: '2027-04-07', overrideReminders: [{ method: 'popup', minutes: 60 }] });
  const T5 = await insert('T5 all-day, popup 15', { ...dateBody('2027-04-06', '2027-04-07'), reminders: POPUP15 });
  await tool('T5 allDay false and useDefaultReminders true in one call', { eventId: T5.id, allDay: false, startTime: '2027-04-06T09:00:00', endTime: '2027-04-06T10:00:00', timeZone: TZ, useDefaultReminders: true });
  await tool('T5 then useDefaultReminders true alone', { eventId: T5.id, useDefaultReminders: true });
} catch (e) {
  log('aborted', String(e?.message ?? e));
} finally {
  let cancelled = 0;
  for (const eventId of created) {
    try {
      await api.events.delete({ calendarId: 'primary', eventId, sendUpdates: 'none' });
      const { data } = await api.events.get({ calendarId: 'primary', eventId });
      if (data.status === 'cancelled') cancelled++;
    } catch (e) {
      log('cleanup error', { eventId, error: String(e?.message ?? e) });
    }
  }
  log('cleanup', { created: created.length, readBackCancelled: cancelled });
  await client.close();
}
