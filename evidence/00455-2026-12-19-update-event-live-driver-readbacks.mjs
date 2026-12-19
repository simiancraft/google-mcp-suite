// Live pairwise pass for #455: update_event switching an event between all-day and timed, and
// back to default or no reminders, against the dedicated test account, over stdio, at one built
// checkout. Every event and calendar it touches is one it created, and it deletes them all.
// Each of the issue's four rows logs the event as get_event returns it before the update, the
// update_event input and result, and the event as get_event returns it afterwards; cleanup logs
// every delete_event with the status read back.
// usage: node live-driver.mjs <checkout> <transcript-out>
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [, , checkout, outFile] = process.argv;
const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
const commit = git('rev-parse', 'HEAD');
const trackedChanges = git('status', '--porcelain', '--untracked-files=no').split('\n').filter(Boolean).length;
const sdk = (p) =>
  import(pathToFileURL(`${checkout}/node_modules/@modelcontextprotocol/sdk/dist/esm/${p}`).href);
const { Client } = await sdk('client/index.js');
const { StdioClientTransport } = await sdk('client/stdio.js');

const redactions = [];
// An event's htmlLink carries the account address inside its base64 eid, so the eid is dropped.
const red = (s) =>
  redactions.reduce((acc, [a, b]) => acc.split(a).join(b), s).replace(/eid=[A-Za-z0-9_-]+/g, 'eid=[redacted]');
const log = (kind, payload) => {
  const line = red(JSON.stringify([new Date().toISOString(), kind, payload]));
  console.log(line);
  appendFileSync(outFile, `${line}\n`);
};
// Groups: "row" is one of the issue's four rows; "switch" is another path that needs the old form
// or the old overrides cleared; "neighbor" is a path the change must not disturb; "patch_event"
// backs the documented limit; "cleanup" is the pairwise teardown.
const tally = {};
const check = (group, name, cond, detail) => {
  tally[group] ??= { ok: 0, fail: 0 };
  tally[group][cond ? 'ok' : 'fail']++;
  log(cond ? 'check ok' : 'check FAIL', detail === undefined ? { group, name } : { group, name, detail });
  return cond;
};

async function connect(service) {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [`${checkout}/dist/${service}/index.js`],
    env: { ...process.env, GOOGLE_MCP_ACCOUNT: 'agents' },
    stderr: 'pipe',
  });
  transport.stderr?.on('data', (d) => log(`${service} stderr`, String(d)));
  const client = new Client({ name: 'proof-455', version: '1.0.0' });
  await client.connect(transport);
  const { tools } = await client.listTools();
  return { client, tools, transport };
}

// Returns { ok, result } or { ok: false, error }; never throws for a tool error.
async function attempt(c, name, input, { quiet = false } = {}) {
  try {
    const r = await c.client.callTool({ name, arguments: input });
    if (r.isError) {
      const error = (r.content ?? []).map((x) => x.text).join('\n');
      log(`call ${name} (isError)`, { input, error });
      return { ok: false, error };
    }
    if (!quiet) log(`call ${name}`, { input, result: r.structuredContent });
    return { ok: true, result: r.structuredContent };
  } catch (e) {
    const error = String(e?.message ?? e);
    log(`call ${name} (threw)`, { input, error });
    return { ok: false, error };
  }
}
async function call(c, name, input, opts) {
  const r = await attempt(c, name, input, opts);
  if (!r.ok) throw new Error(`${name} failed: ${r.error}`);
  return r.result;
}

const TZ = 'America/Chicago'; // UTC-05:00 on every date used here (daylight time from 2027-03-14)
const stamp = new Date().toISOString();
const tag = `proof-455 ${stamp}`;
const GUEST = 'proof-455-guest@example.invalid';
const NONE = { notificationLevel: 'NONE' };
const POPUP15 = [{ method: 'popup', minutes: 15 }];

const created = { calendars: [], events: [] }; // events: [calendarId, eventId]
let cal;
let baselineIds = [];

const at = (iso) => Date.parse(iso);
const rem = (e) => ({ useDefaultReminders: e.useDefaultReminders, overrideReminders: e.overrideReminders ?? [] });
const bounds = (e) => ({ start: e.start, end: e.end });
const isAllDay = (e, s, n) => e.start?.date === s && e.end?.date === n && !e.start?.dateTime && !e.end?.dateTime;
const isTimed = (e, s, n) => at(e.start?.dateTime) === at(s) && at(e.end?.dateTime) === at(n) && !e.start?.date && !e.end?.date;
const hasPopup15 = (e) => e.useDefaultReminders === false && (e.overrideReminders ?? []).some((r) => r.method === 'popup' && r.minutes === 15);
const noReminders = (e) => e.useDefaultReminders === false && (e.overrideReminders ?? []).length === 0;
const defaults = (e) => e.useDefaultReminders === true && (e.overrideReminders ?? []).length === 0;

try {
  cal = await connect('calendar');
  const primaryMeta = await call(cal, 'get_calendar', { calendarId: 'primary' }, { quiet: true });
  const self = primaryMeta.id;
  redactions.push([self, '[test account]']);
  log('head', { commit, trackedChanges, note: 'server dist/calendar/index.js built from this commit, over stdio, GOOGLE_MCP_ACCOUNT bound to the test account' });

  const describe = (toolName, fields) => {
    const t = cal.tools.find((x) => x.name === toolName);
    const props = t?.inputSchema?.properties ?? {};
    log(`tools/list ${toolName}`, Object.fromEntries(fields.map((f) => [f, props[f]?.description])));
  };
  describe('update_event', ['startTime', 'endTime', 'allDay', 'timeZone', 'useDefaultReminders', 'overrideReminders']);
  describe('patch_event', ['start', 'end']);

  const base = await call(cal, 'list_calendars', { pageSize: 250 }, { quiet: true });
  baselineIds = base.calendars.map((c) => c.id).sort();
  const primaryEntry = await call(cal, 'get_calendar_entry', { calendarId: 'primary' }, { quiet: true });
  const primaryDefaults = primaryEntry.defaultReminders ?? [];
  log('baseline', { calendars: baselineIds.length, primaryDefaultReminders: primaryDefaults });
  // Google stores an all-day event's "calendar defaults" as explicit overrides equal to the
  // calendar's defaultReminders, on insert, full replace, and patch alike (see the reminders
  // probe), so on an all-day event either stored shape counts as the defaults.
  const sameReminders = (a, b) => JSON.stringify([...a].map((r) => `${r.method}:${r.minutes}`).sort()) === JSON.stringify([...b].map((r) => `${r.method}:${r.minutes}`).sort());
  const defaultsOnAllDay = (e) => defaults(e) || (e.useDefaultReminders === false && sameReminders(e.overrideReminders ?? [], primaryDefaults));
  const A = (await call(cal, 'create_calendar', { summary: `${tag} secondary`, timeZone: TZ })).id;
  created.calendars.push(A);

  const mk = async (calendarId, label, fields) => {
    const e = await call(cal, 'create_event', { summary: `${tag} ${label}`, calendarId, ...NONE, ...fields });
    created.events.push([calendarId, e.id]);
    return e;
  };
  const timed = (day, extra = {}) => ({ startTime: `${day}T10:00:00`, endTime: `${day}T11:00:00`, timeZone: TZ, ...extra });
  const wholeDay = (start, end, extra = {}) => ({ startTime: start, endTime: end, allDay: true, ...extra });
  const upd = (calendarId, eventId, fields) => attempt(cal, 'update_event', { eventId, calendarId, ...NONE, ...fields });
  const state = (e) => ({ status: e.status, start: e.start, end: e.end, useDefaultReminders: e.useDefaultReminders, overrideReminders: e.overrideReminders ?? [] });
  const read = async (calendarId, eventId, label = 'read back after the update') => {
    const e = await call(cal, 'get_event', { calendarId, eventId }, { quiet: true });
    log(`get_event (${label})`, { calendarId, eventId, ...state(e) });
    return e;
  };

  // ================= The issue's four rows, each on its own fresh event, on two calendars.
  for (const [where, calendarId] of [['primary', 'primary'], ['secondary calendar', A]]) {
    // Row 2: allDay true with date bounds, on a timed event.
    const T = await mk(calendarId, `row2 timed (${where})`, timed('2027-03-16', { overrideReminders: POPUP15 }));
    check('neighbor', `create_event timed with a 15-minute popup override (${where})`, isTimed(T, '2027-03-16T10:00:00-05:00', '2027-03-16T11:00:00-05:00') && hasPopup15(T), { ...bounds(T), ...rem(T) });
    await read(calendarId, T.id, 'before row 2');
    const r2 = await upd(calendarId, T.id, { allDay: true, startTime: '2027-03-16', endTime: '2027-03-17' });
    const r2read = await read(calendarId, T.id);
    check('row', `row 2 (${where}): allDay true with date bounds on a timed event switches it to all-day`, r2.ok && isAllDay(r2.result, '2027-03-16', '2027-03-17') && isAllDay(r2read, '2027-03-16', '2027-03-17'), r2.ok ? { returned: bounds(r2.result), readBack: bounds(r2read) } : { error: r2.error, readBack: bounds(r2read) });
    check('neighbor', `row 2 (${where}): the override is kept, no reminder field was sent`, hasPopup15(r2read), rem(r2read));

    // Row 1: allDay false with timed startTime, endTime, and timeZone, on an all-day event.
    const D = await mk(calendarId, `row1 all-day (${where})`, wholeDay('2027-03-17', '2027-03-18'));
    check('neighbor', `create_event all-day with an exclusive end date (${where})`, isAllDay(D, '2027-03-17', '2027-03-18'), bounds(D));
    await read(calendarId, D.id, 'before row 1');
    const r1 = await upd(calendarId, D.id, { allDay: false, startTime: '2027-03-17T09:00:00', endTime: '2027-03-17T09:45:00', timeZone: TZ });
    const r1read = await read(calendarId, D.id);
    check('row', `row 1 (${where}): allDay false with timed bounds and timeZone on an all-day event switches it to timed`, r1.ok && isTimed(r1.result, '2027-03-17T09:00:00-05:00', '2027-03-17T09:45:00-05:00') && isTimed(r1read, '2027-03-17T09:00:00-05:00', '2027-03-17T09:45:00-05:00') && r1read.start.timeZone === TZ, r1.ok ? { returned: bounds(r1.result), readBack: bounds(r1read) } : { error: r1.error, readBack: bounds(r1read) });

    // Row 3: useDefaultReminders true on an event with one popup override at 15 minutes.
    const R3 = await mk(calendarId, `row3 override (${where})`, timed('2027-03-18', { overrideReminders: POPUP15 }));
    await read(calendarId, R3.id, 'before row 3');
    const r3 = await upd(calendarId, R3.id, { useDefaultReminders: true });
    const r3read = await read(calendarId, R3.id);
    check('row', `row 3 (${where}): useDefaultReminders true on an event with an override switches it to the calendar defaults`, r3.ok && defaults(r3.result) && defaults(r3read), r3.ok ? { returned: rem(r3.result), readBack: rem(r3read) } : { error: r3.error, readBack: rem(r3read) });
    check('neighbor', `row 3 (${where}): the bounds are untouched`, isTimed(r3read, '2027-03-18T10:00:00-05:00', '2027-03-18T11:00:00-05:00'), bounds(r3read));

    // Row 4: useDefaultReminders false alone on an event with one popup override at 15 minutes.
    const R4 = await mk(calendarId, `row4 override (${where})`, timed('2027-03-19', { overrideReminders: POPUP15 }));
    await read(calendarId, R4.id, 'before row 4');
    const r4 = await upd(calendarId, R4.id, { useDefaultReminders: false });
    const r4read = await read(calendarId, R4.id);
    check('row', `row 4 (${where}): useDefaultReminders false alone on an event with an override disables reminders`, r4.ok && noReminders(r4.result) && noReminders(r4read), r4.ok ? { returned: rem(r4.result), readBack: rem(r4read) } : { error: r4.error, readBack: rem(r4read) });

    // The sequence the issue's pass used on one event: restore the override, then row 3, then row 4.
    const o1 = await upd(calendarId, R4.id, { overrideReminders: POPUP15 });
    check('neighbor', `overrideReminders sets the override again (${where})`, o1.ok && hasPopup15(o1.result), o1.ok ? rem(o1.result) : o1.error);
    const o2 = await upd(calendarId, R4.id, { useDefaultReminders: true });
    check('switch', `one event, in sequence: override, then useDefaultReminders true (${where})`, o2.ok && defaults(o2.result), o2.ok ? rem(o2.result) : o2.error);
    const o3 = await upd(calendarId, R4.id, { overrideReminders: POPUP15 });
    check('neighbor', `overrideReminders from the defaults sets the override (${where})`, o3.ok && hasPopup15(o3.result), o3.ok ? rem(o3.result) : o3.error);
    const o4 = await upd(calendarId, R4.id, { useDefaultReminders: false });
    check('switch', `one event, in sequence: override, then useDefaultReminders false alone (${where})`, o4.ok && noReminders(o4.result), o4.ok ? rem(o4.result) : o4.error);
  }

  // ================= Other switches that need the old form cleared (primary).
  // Round trip on one event: timed, all-day, timed, all-day.
  const RT = await mk('primary', 'round trip', timed('2027-03-22'));
  const rt1 = await upd('primary', RT.id, { allDay: true, startTime: '2027-03-22', endTime: '2027-03-24' });
  check('switch', 'round trip 1: timed to a two-day all-day event', rt1.ok && isAllDay(rt1.result, '2027-03-22', '2027-03-24'), rt1.ok ? bounds(rt1.result) : rt1.error);
  const rt2 = await upd('primary', RT.id, { allDay: false, startTime: '2027-03-23T14:00:00-05:00', endTime: '2027-03-23T15:30:00-05:00', timeZone: TZ });
  check('switch', 'round trip 2: back to timed', rt2.ok && isTimed(rt2.result, '2027-03-23T14:00:00-05:00', '2027-03-23T15:30:00-05:00'), rt2.ok ? bounds(rt2.result) : rt2.error);
  const rt3 = await upd('primary', RT.id, { allDay: true, startTime: '2027-03-25', endTime: '2027-03-26' });
  const rt3read = await read('primary', RT.id);
  check('switch', 'round trip 3: to all-day again, read back', rt3.ok && isAllDay(rt3read, '2027-03-25', '2027-03-26'), rt3.ok ? bounds(rt3read) : rt3.error);

  // The form inferred from the bounds, with no allDay flag.
  const I1 = await mk('primary', 'inferred to all-day', timed('2027-03-22'));
  const i1 = await upd('primary', I1.id, { startTime: '2027-03-22', endTime: '2027-03-23' });
  check('switch', 'date-only bounds without allDay on a timed event switch it to all-day', i1.ok && isAllDay(i1.result, '2027-03-22', '2027-03-23'), i1.ok ? bounds(i1.result) : i1.error);
  const I2 = await mk('primary', 'inferred to timed', wholeDay('2027-03-22', '2027-03-23'));
  const i2 = await upd('primary', I2.id, { startTime: '2027-03-22T08:00:00', endTime: '2027-03-22T08:30:00', timeZone: TZ });
  check('switch', 'timed bounds without allDay on an all-day event switch it to timed', i2.ok && isTimed(i2.result, '2027-03-22T08:00:00-05:00', '2027-03-22T08:30:00-05:00'), i2.ok ? bounds(i2.result) : i2.error);

  // Form and reminders in one call, on an event that also carries a guest and other fields.
  const C = await mk('primary', 'combined', timed('2027-03-23', {
    overrideReminders: POPUP15,
    description: 'Disposable event for the #455 live pass.',
    location: 'Norman, OK',
    colorId: '5',
    attendees: [{ email: GUEST, displayName: 'Proof guest', optionalAttendee: true }],
  }));
  const c1 = await upd('primary', C.id, { allDay: true, startTime: '2027-03-23', endTime: '2027-03-24', useDefaultReminders: true });
  const c1read = await read('primary', C.id);
  check('switch', 'one call switches a timed event to all-day and replaces its 15-minute override with the calendar defaults (stored on an all-day event as overrides equal to the calendar defaultReminders)', c1.ok && isAllDay(c1read, '2027-03-23', '2027-03-24') && !hasPopup15(c1read) && defaultsOnAllDay(c1read), c1.ok ? { ...bounds(c1read), ...rem(c1read), primaryDefaults } : c1.error);
  check('neighbor', 'after that call the description, location, color, and guest are as created', c1read.description === C.description && c1read.location === 'Norman, OK' && c1read.colorId === '5' && (c1read.attendees ?? []).some((a) => a.email === GUEST && a.optionalAttendee === true), { description: c1read.description, location: c1read.location, colorId: c1read.colorId, attendees: c1read.attendees });

  const C2 = await mk('primary', 'combined reverse', wholeDay('2027-03-23', '2027-03-24', { overrideReminders: POPUP15 }));
  const c2 = await upd('primary', C2.id, { allDay: false, startTime: '2027-03-23T09:00:00', endTime: '2027-03-23T10:00:00', timeZone: TZ, useDefaultReminders: true });
  const c2read = await read('primary', C2.id);
  check('switch', 'one call switches an all-day event to timed and its override to the calendar defaults', c2.ok && isTimed(c2read, '2027-03-23T09:00:00-05:00', '2027-03-23T10:00:00-05:00') && defaults(c2read), c2.ok ? { ...bounds(c2read), ...rem(c2read) } : c2.error);
  const C3 = await mk('primary', 'combined disable', timed('2027-03-23', { overrideReminders: POPUP15 }));
  const c3 = await upd('primary', C3.id, { allDay: true, startTime: '2027-03-23', endTime: '2027-03-24', useDefaultReminders: false });
  const c3read = await read('primary', C3.id);
  check('switch', 'one call switches a timed event to all-day and disables its reminders', c3.ok && isAllDay(c3read, '2027-03-23', '2027-03-24') && noReminders(c3read), c3.ok ? { ...bounds(c3read), ...rem(c3read) } : c3.error);

  // ================= Neighbors: same-form updates, which now also carry a null for the other form.
  const N = await mk('primary', 'neighbor timed', timed('2027-03-24', { overrideReminders: POPUP15, description: 'Disposable event for the #455 live pass.' }));
  const n0 = await upd('primary', N.id, { summary: `${tag} neighbor timed, renamed` });
  check('neighbor', 'a summary-only update keeps the override, the bounds, and the description', n0.ok && hasPopup15(n0.result) && isTimed(n0.result, '2027-03-24T10:00:00-05:00', '2027-03-24T11:00:00-05:00') && n0.result.description === N.description, n0.ok ? { ...bounds(n0.result), ...rem(n0.result) } : n0.error);
  const n1 = await upd('primary', N.id, { startTime: '2027-03-24T12:00:00', endTime: '2027-03-24T12:45:00', timeZone: TZ });
  check('neighbor', 'timed to new timed bounds', n1.ok && isTimed(n1.result, '2027-03-24T12:00:00-05:00', '2027-03-24T12:45:00-05:00'), n1.ok ? bounds(n1.result) : n1.error);
  const n2 = await upd('primary', N.id, { startTime: '2027-03-24T13:00:00', timeZone: TZ });
  check('neighbor', 'a timed start alone keeps the 45-minute duration', n2.ok && isTimed(n2.result, '2027-03-24T13:00:00-05:00', '2027-03-24T13:45:00-05:00'), n2.ok ? bounds(n2.result) : n2.error);
  const n3 = await upd('primary', N.id, { endTime: '2027-03-24T14:30:00-05:00' });
  check('neighbor', 'a timed end alone moves only the end', n3.ok && isTimed(n3.result, '2027-03-24T13:00:00-05:00', '2027-03-24T14:30:00-05:00'), n3.ok ? bounds(n3.result) : n3.error);
  const n4 = await upd('primary', N.id, { timeZone: 'America/New_York' });
  check('neighbor', 'a zone alone changes the zone and keeps the instants', n4.ok && isTimed(n4.result, '2027-03-24T13:00:00-05:00', '2027-03-24T14:30:00-05:00') && n4.result.start.timeZone === 'America/New_York' && n4.result.end.timeZone === 'America/New_York', n4.ok ? bounds(n4.result) : n4.error);
  const n5 = await upd('primary', N.id, { overrideReminders: [] });
  check('neighbor', 'overrideReminders [] disables reminders', n5.ok && noReminders(n5.result), n5.ok ? rem(n5.result) : n5.error);
  const n6 = await upd('primary', N.id, { useDefaultReminders: true });
  check('neighbor', 'useDefaultReminders true on an event without overrides', n6.ok && defaults(n6.result), n6.ok ? rem(n6.result) : n6.error);
  const n7 = await upd('primary', N.id, { useDefaultReminders: false });
  check('neighbor', 'useDefaultReminders false on an event using the defaults disables reminders', n7.ok && noReminders(n7.result), n7.ok ? rem(n7.result) : n7.error);
  const n8 = await upd('primary', N.id, { overrideReminders: [{ method: 'email', minutes: 60 }, { method: 'popup', minutes: 5 }] });
  check('neighbor', 'overrideReminders with two entries sets both', n8.ok && n8.result.useDefaultReminders === false && (n8.result.overrideReminders ?? []).length === 2, n8.ok ? rem(n8.result) : n8.error);

  const M = await mk('primary', 'neighbor all-day', wholeDay('2027-03-22', '2027-03-24'));
  const m1 = await upd('primary', M.id, { allDay: true, startTime: '2027-03-25', endTime: '2027-03-27' });
  check('neighbor', 'all-day to new all-day dates', m1.ok && isAllDay(m1.result, '2027-03-25', '2027-03-27'), m1.ok ? bounds(m1.result) : m1.error);
  const m2 = await upd('primary', M.id, { startTime: '2027-03-29' });
  check('neighbor', 'an all-day start alone keeps the two-day length', m2.ok && isAllDay(m2.result, '2027-03-29', '2027-03-31'), m2.ok ? bounds(m2.result) : m2.error);
  const m3 = await upd('primary', M.id, { endTime: '2027-04-01' });
  check('neighbor', 'an all-day end alone moves only the end', m3.ok && isAllDay(m3.result, '2027-03-29', '2027-04-01'), m3.ok ? bounds(m3.result) : m3.error);

  // A recurring series and one of its instances (secondary calendar).
  const S = await mk(A, 'series', { startTime: '2027-03-15T15:00:00', endTime: '2027-03-15T15:30:00', timeZone: TZ, recurrenceData: ['RRULE:FREQ=DAILY;COUNT=3'] });
  const s1 = await upd(A, S.id, { startTime: '2027-03-15T16:00:00', endTime: '2027-03-15T16:30:00', timeZone: TZ });
  check('neighbor', 'a recurring series moves to new timed bounds', s1.ok && isTimed(s1.result, '2027-03-15T16:00:00-05:00', '2027-03-15T16:30:00-05:00') && (s1.result.recurrence ?? []).includes('RRULE:FREQ=DAILY;COUNT=3'), s1.ok ? { ...bounds(s1.result), recurrence: s1.result.recurrence } : s1.error);
  const inst = await call(cal, 'list_event_instances', { calendarId: A, eventId: S.id }, { quiet: true });
  const instances = inst.items ?? inst.events ?? [];
  check('neighbor', 'the series still expands into three instances, the first at the new time', instances.length === 3 && at(instances[0]?.start?.dateTime) === at('2027-03-15T16:00:00-05:00'), instances.map((i) => i.start));
  if (instances[1]) {
    const s2 = await upd(A, instances[1].id, { startTime: '2027-03-16T17:00:00', timeZone: TZ });
    check('neighbor', 'a start alone on one instance keeps its 30-minute duration', s2.ok && isTimed(s2.result, '2027-03-16T17:00:00-05:00', '2027-03-16T17:30:00-05:00'), s2.ok ? bounds(s2.result) : s2.error);
  }

  // ================= Observations: recorded, not counted. Paths the issue does not name.
  const obs = async (name, p) => {
    const r = await p;
    log('observation', { name, outcome: r.ok ? { ...bounds(r.result), ...rem(r.result), recurrence: r.result.recurrence } : { refused: r.error } });
    return r;
  };
  const O1 = await mk('primary', 'observe mixed end', timed('2027-03-25'));
  await obs('a date-only end alone on a timed event (its form differs from the event)', upd('primary', O1.id, { endTime: '2027-03-27' }));
  log('observation', { name: 'that event read back', outcome: bounds(await read('primary', O1.id)) });
  await obs('a date-only start alone on a timed event', upd('primary', O1.id, { startTime: '2027-03-26' }));
  const O2 = await mk('primary', 'observe offset only', wholeDay('2027-03-25', '2027-03-26'));
  await obs('all-day to timed with a UTC offset and no timeZone', upd('primary', O2.id, { allDay: false, startTime: '2027-03-25T09:00:00-05:00', endTime: '2027-03-25T10:00:00-05:00' }));
  const O3 = await mk('primary', 'observe timed to all-day keeps zone', timed('2027-03-25'));
  await obs('timed to all-day: what the stored bounds carry afterwards', upd('primary', O3.id, { allDay: true, startTime: '2027-03-25', endTime: '2027-03-26' }));
  await obs('a recurring timed series switched to all-day', upd(A, S.id, { allDay: true, startTime: '2027-03-15', endTime: '2027-03-16' }));
  const inst2 = await attempt(cal, 'list_event_instances', { calendarId: A, eventId: S.id }, { quiet: true });
  log('observation', { name: 'the series instances after that call', outcome: inst2.ok ? (inst2.result.items ?? inst2.result.events ?? []).map((i) => i.start) : inst2.error });

  // ================= patch_event: the documented limit.
  const P1 = await mk('primary', 'patch all-day', wholeDay('2027-03-29', '2027-03-30'));
  const p1 = await attempt(cal, 'patch_event', { eventId: P1.id, calendarId: 'primary', sendUpdates: 'none', start: { dateTime: '2027-03-29T09:00:00-05:00', timeZone: TZ }, end: { dateTime: '2027-03-29T10:00:00-05:00', timeZone: TZ } });
  const p1read = await read('primary', P1.id);
  check('patch_event', 'patch_event with timed bounds on an all-day event is refused with "Invalid start time." and the event is unchanged', !p1.ok && /Invalid start time\./.test(p1.error) && isAllDay(p1read, '2027-03-29', '2027-03-30'), p1.ok ? bounds(p1.result) : { error: p1.error, readBack: bounds(p1read) });
  const P2 = await mk('primary', 'patch timed', timed('2027-03-29'));
  const p2 = await attempt(cal, 'patch_event', { eventId: P2.id, calendarId: 'primary', sendUpdates: 'none', start: { date: '2027-03-29' }, end: { date: '2027-03-30' } });
  const p2read = await read('primary', P2.id);
  check('patch_event', 'patch_event with date bounds on a timed event is refused with "Invalid start time." and the event is unchanged', !p2.ok && /Invalid start time\./.test(p2.error) && isTimed(p2read, '2027-03-29T10:00:00-05:00', '2027-03-29T11:00:00-05:00'), p2.ok ? bounds(p2.result) : { error: p2.error, readBack: bounds(p2read) });
  const p3 = await attempt(cal, 'patch_event', { eventId: P2.id, calendarId: 'primary', sendUpdates: 'none', start: { dateTime: '2027-03-29T09:00:00-05:00', date: null, timeZone: TZ }, end: { dateTime: '2027-03-29T10:00:00-05:00', date: null, timeZone: TZ } });
  check('patch_event', 'patch_event input cannot carry a null to clear the other form (refused before any request)', !p3.ok, p3.ok ? bounds(p3.result) : p3.error);
  const p4 = await attempt(cal, 'patch_event', { eventId: P2.id, calendarId: 'primary', sendUpdates: 'none', start: { dateTime: '2027-03-29T13:00:00-05:00', timeZone: TZ }, end: { dateTime: '2027-03-29T14:00:00-05:00', timeZone: TZ } });
  check('patch_event', 'patch_event with bounds in the form the event has moves it', p4.ok && isTimed(p4.result, '2027-03-29T13:00:00-05:00', '2027-03-29T14:00:00-05:00'), p4.ok ? bounds(p4.result) : p4.error);
  const p5 = await upd('primary', P1.id, { allDay: false, startTime: '2027-03-29T09:00:00', endTime: '2027-03-29T10:00:00', timeZone: TZ });
  check('switch', 'update_event with allDay makes the switch patch_event refused, on the same event', p5.ok && isTimed(p5.result, '2027-03-29T09:00:00-05:00', '2027-03-29T10:00:00-05:00'), p5.ok ? bounds(p5.result) : p5.error);
} catch (e) {
  check('aborted', 'the pass ran to its end', false, String(e?.message ?? e));
} finally {
  // ---- cleanup: delete every event and confirm cancelled, then the calendar, then compare to the baseline.
  try {
    if (cal) {
      let cancelled = 0;
      const notCancelled = [];
      for (const [calendarId, eventId] of created.events) {
        const d = await attempt(cal, 'delete_event', { calendarId, eventId, ...NONE }, { quiet: true });
        const g = await attempt(cal, 'get_event', { calendarId, eventId }, { quiet: true });
        log('cleanup delete_event, then get_event', { calendarId, eventId, deleted: d.ok ? true : d.error, statusReadBack: g.ok ? g.result.status : g.error });
        if (d.ok && g.ok && g.result.status === 'cancelled') cancelled++;
        else notCancelled.push({ eventId, deleted: d.ok ? true : d.error, status: g.ok ? g.result.status : g.error });
      }
      check('cleanup', `delete_event: all ${created.events.length} events this pass created read back cancelled`, cancelled === created.events.length, { cancelled, notCancelled });
      for (const calendarId of created.calendars) {
        const d = await attempt(cal, 'delete_calendar', { calendarId });
        check('cleanup', 'delete_calendar: the secondary calendar this pass created', d.ok, d.ok ? undefined : d.error);
      }
      const after = await attempt(cal, 'list_calendars', { pageSize: 250 }, { quiet: true });
      const afterIds = after.ok ? after.result.calendars.map((c) => c.id).sort() : [];
      check('cleanup', 'list_calendars after cleanup equals the baseline', JSON.stringify(afterIds) === JSON.stringify(baselineIds), { before: baselineIds.length, after: afterIds.length });
    }
  } catch (e) {
    check('cleanup', 'cleanup ran to its end', false, String(e?.message ?? e));
  }
  const fails = Object.values(tally).reduce((n, g) => n + g.fail, 0);
  const oks = Object.values(tally).reduce((n, g) => n + g.ok, 0);
  log('verdict', { result: fails === 0 ? 'PASS' : 'FAIL', checksPassed: oks, checksFailed: fails, byGroup: tally });
  await cal?.client.close();
  process.exit(fails === 0 ? 0 : 1);
}
