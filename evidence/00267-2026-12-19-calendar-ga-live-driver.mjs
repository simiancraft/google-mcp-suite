// Live pairwise pass for #267: the ten Event tools and methods, suggest_time, and
// list_calendars against the dedicated test account, over stdio, at one built head.
// usage: node driver.mjs <checkout> <transcript-out>
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [, , checkout, outFile] = process.argv;
const sdk = (p) =>
  import(pathToFileURL(`${checkout}/node_modules/@modelcontextprotocol/sdk/dist/esm/${p}`).href);
const { Client } = await sdk('client/index.js');
const { StdioClientTransport } = await sdk('client/stdio.js');

const redactions = [];
const red = (s) => redactions.reduce((acc, [a, b]) => acc.split(a).join(b), s);
const log = (kind, payload) => {
  const line = red(JSON.stringify([new Date().toISOString(), kind, payload]));
  console.log(line);
  appendFileSync(outFile, `${line}\n`);
};
let oks = 0;
let fails = 0;
const blocked = [];
const check = (name, cond, detail) => {
  if (cond) oks++;
  else fails++;
  log(cond ? 'check ok' : 'check FAIL', detail === undefined ? name : { name, detail });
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
  const client = new Client({ name: 'proof-267', version: '1.0.0' });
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

const TZ = 'America/Chicago';
const stamp = new Date().toISOString();
const tag = `proof-267 ${stamp}`;
const GUEST = 'proof-267-guest@example.invalid';
const UNREADABLE = 'proof-267-unreadable@example.invalid';

const created = { calendars: [], primaryEvents: [], files: [] };
let cal;
let drive;
let baselineIds = [];

const overlaps = (slot, startIso, endIso) =>
  Date.parse(slot.startTime) < Date.parse(endIso) && Date.parse(slot.endTime) > Date.parse(startIso);

try {
  cal = await connect('calendar');
  drive = await connect('drive');

  // Learn the account address quietly, then redact it everywhere.
  const primaryMeta = await call(cal, 'get_calendar', { calendarId: 'primary' }, { quiet: true });
  const self = primaryMeta.id;
  redactions.push([self, '[test account]']);
  log('head', { checkout, note: 'server dist/calendar/index.js and dist/drive/index.js over stdio' });

  const wanted = [
    'create_event', 'update_event', 'list_events', 'get_event', 'respond_to_event', 'delete_event',
    'suggest_time', 'list_calendars', 'patch_event', 'move_event', 'quick_add_event',
    'list_event_instances', 'create_calendar', 'delete_calendar', 'get_calendar',
  ];
  for (const name of wanted) {
    const t = cal.tools.find((x) => x.name === name);
    if (!check(`tools/list carries ${name}`, Boolean(t))) continue;
    log(`tools/list ${name}`, {
      annotations: t.annotations,
      _meta: t._meta,
      required: t.inputSchema?.required ?? [],
      properties: Object.keys(t.inputSchema?.properties ?? {}),
      hasOutputSchema: Boolean(t.outputSchema),
    });
  }
  log('tools/list count', cal.tools.length);

  // list_calendars: the baseline the pass must restore.
  const base = await call(cal, 'list_calendars', { pageSize: 250 });
  baselineIds = base.calendars.map((c) => c.id).sort();
  check('list_calendars returns the primary calendar', baselineIds.includes(self));

  // Disposable calendars: A holds events, B is the move destination.
  const A = (await call(cal, 'create_calendar', { summary: `${tag} events`, timeZone: TZ })).id;
  created.calendars.push(A);
  const B = (await call(cal, 'create_calendar', { summary: `${tag} move destination`, timeZone: TZ })).id;
  created.calendars.push(B);

  // Disposable Drive files to attach.
  const mkFile = async (n) => {
    const f = await call(drive, 'create_file', {
      title: `${tag} attachment ${n}.txt`,
      contentMimeType: 'text/plain',
      textContent: `Disposable attachment ${n} for the #267 live pass.`,
      disableConversionToGoogleType: true,
    });
    created.files.push(f.id);
    return { id: f.id, url: `https://drive.google.com/open?id=${f.id}`, title: `${tag} attachment ${n}.txt` };
  };
  const F1 = await mkFile(1);
  const F2 = await mkFile(2);

  // ---- create_event with the GA inputs, on primary (self is organizer and attendee).
  const e1Start = '2027-01-04T10:00:00-06:00';
  const e1End = '2027-01-04T11:00:00-06:00';
  const E1 = await call(cal, 'create_event', {
    summary: `${tag} E1`,
    startTime: e1Start,
    endTime: e1End,
    timeZone: TZ,
    description: 'Disposable event for the #267 live pass.',
    location: 'Norman, OK',
    attendees: [{ email: self, responseStatus: 'needsAction' }],
    attachments: [{ fileUrl: F1.url, title: F1.title }],
    guestPermissions: { guestsCanInviteOthers: false, guestsCanModify: false, guestsCanSeeGuests: true },
    availability: 'AVAILABILITY_FREE',
    overrideReminders: [{ method: 'popup', minutes: 15 }],
    addGoogleMeetUrl: true,
    visibility: 'private',
    colorId: '5',
    eventType: 'DEFAULT',
    notificationLevel: 'NONE',
  });
  created.primaryEvents.push(E1.id);
  check('create_event: self is an attendee', (E1.attendees ?? []).some((a) => a.email === self));
  check('create_event: attachment F1 present', (E1.attachments ?? []).some((a) => a.fileUrl.includes(F1.id)), E1.attachments);
  // Google omits a permission equal to its default (invite true, modify false, see guests true).
  const perms = (p) => ({ invite: p?.guestsCanInviteOthers ?? true, modify: p?.guestsCanModify ?? false, see: p?.guestsCanSeeGuests ?? true });
  check('create_event: guestPermissions in effect as sent (defaults applied to omitted fields)', JSON.stringify(perms(E1.guestPermissions)) === JSON.stringify({ invite: false, modify: false, see: true }), E1.guestPermissions);
  check('create_event: availability FREE', E1.availability === 'AVAILABILITY_FREE', { availability: E1.availability, transparency: E1.transparency });
  check('create_event: override reminder 15 min popup', (E1.overrideReminders ?? []).some((r) => r.method === 'popup' && r.minutes === 15) && E1.useDefaultReminders === false, { overrideReminders: E1.overrideReminders, useDefaultReminders: E1.useDefaultReminders });
  check('create_event: Meet conferenceData created', Boolean(E1.conferenceData) && /meet\.google\.com/.test(JSON.stringify(E1.conferenceData)), E1.conferenceUrl);
  check('create_event: visibility private, colorId 5, eventType default', E1.visibility === 'private' && E1.colorId === '5' && /default/i.test(String(E1.eventType)), { visibility: E1.visibility, colorId: E1.colorId, eventType: E1.eventType });

  // ---- get_event
  const g1 = await call(cal, 'get_event', { eventId: E1.id });
  check('get_event: same id, status confirmed', g1.id === E1.id && g1.status === 'confirmed');

  // ---- list_events filters
  const win = { startTime: '2027-01-04T00:00:00-06:00', endTime: '2027-01-05T00:00:00-06:00', timeZone: TZ, orderBy: 'startTime', fullText: 'proof-267' };
  const ids = (r) => (r.events ?? []).map((e) => e.id);
  const lDefault = await call(cal, 'list_events', { ...win, eventType: ['DEFAULT'] });
  check('list_events eventType [DEFAULT] includes E1', ids(lDefault).includes(E1.id));
  const lFocus = await call(cal, 'list_events', { ...win, eventType: ['FOCUS_TIME'] });
  check('list_events eventType [FOCUS_TIME] excludes E1', !ids(lFocus).includes(E1.id));
  const lLegacy = await call(cal, 'list_events', { ...win, eventTypeFilter: ['default'] });
  check('list_events legacy eventTypeFilter [default] includes E1', ids(lLegacy).includes(E1.id));

  // ---- update_event #1: GA update inputs; start alone preserves duration; untouched fields kept.
  const u1 = await call(cal, 'update_event', {
    eventId: E1.id,
    summary: `${tag} E1 updated`,
    startTime: '2027-01-04T13:00:00',
    timeZone: TZ,
    addedAttendees: [{ email: GUEST, displayName: 'Proof guest', optionalAttendee: true, responseStatus: 'needsAction' }],
    addedAttachments: [{ fileUrl: F2.url, title: F2.title }],
    removedAttachmentFileUrls: [(g1.attachments ?? []).find((a) => a.fileUrl.includes(F1.id))?.fileUrl ?? F1.url],
    availability: 'AVAILABILITY_BUSY',
    guestPermissions: { guestsCanSeeGuests: false },
    notificationLevel: 'NONE',
  });
  check('update_event: start alone preserves the one-hour duration', Date.parse(u1.end.dateTime) - Date.parse(u1.start.dateTime) === 3600000, { start: u1.start, end: u1.end });
  check('update_event: start is 13:00 America/Chicago', Date.parse(u1.start.dateTime) === Date.parse('2027-01-04T13:00:00-06:00'), u1.start);
  check('update_event: guest added as optional', (u1.attendees ?? []).some((a) => a.email === GUEST && a.optionalAttendee === true), (u1.attendees ?? []).find((a) => a.email === GUEST));
  check('update_event: F2 added and F1 removed', (u1.attachments ?? []).some((a) => a.fileUrl.includes(F2.id)) && !(u1.attachments ?? []).some((a) => a.fileUrl.includes(F1.id)), u1.attachments);
  // Google omits transparency when it is opaque (its default); the projection then omits availability.
  check('update_event: availability BUSY in effect (omitted availability means opaque, the default)', (u1.availability ?? 'AVAILABILITY_BUSY') === 'AVAILABILITY_BUSY' && u1.transparency !== 'transparent', { availability: u1.availability, transparency: u1.transparency });
  check('update_event: guestsCanSeeGuests false, invite false kept', JSON.stringify(perms(u1.guestPermissions)) === JSON.stringify({ invite: false, modify: false, see: false }), u1.guestPermissions);
  check('update_event: overrides untouched when no reminder field is sent', (u1.overrideReminders ?? []).some((r) => r.method === 'popup' && r.minutes === 15), u1.overrideReminders);

  // ---- reminder transitions on an event that has overrides (each probe stands alone).
  const rem = (e) => ({ useDefaultReminders: e.useDefaultReminders, overrideReminders: e.overrideReminders ?? [] });
  const rd1 = await attempt(cal, 'update_event', { eventId: E1.id, useDefaultReminders: true, notificationLevel: 'NONE' });
  check('update_event useDefaultReminders true on an event with overrides: switches to calendar defaults', rd1.ok && rd1.result.useDefaultReminders === true && rem(rd1.result).overrideReminders.length === 0, rd1.ok ? rem(rd1.result) : rd1.error);
  if (!rd1.ok) {
    const cur = await call(cal, 'get_event', { eventId: E1.id });
    check('after the refused switch the overrides are unchanged', (cur.overrideReminders ?? []).some((r) => r.minutes === 15), rem(cur));
  }
  const rd2 = await attempt(cal, 'update_event', { eventId: E1.id, useDefaultReminders: false, notificationLevel: 'NONE' });
  check('update_event useDefaultReminders false alone: disables reminders (schema: "False alone disables reminders")', rd2.ok && rd2.result.useDefaultReminders === false && rem(rd2.result).overrideReminders.length === 0, rd2.ok ? rem(rd2.result) : rd2.error);
  const rd3 = await attempt(cal, 'update_event', { eventId: E1.id, overrideReminders: [], notificationLevel: 'NONE' });
  check('update_event overrideReminders []: disables reminders', rd3.ok && rd3.result.useDefaultReminders === false && rem(rd3.result).overrideReminders.length === 0, rd3.ok ? rem(rd3.result) : rd3.error);
  const rd4 = await attempt(cal, 'update_event', { eventId: E1.id, useDefaultReminders: true, notificationLevel: 'NONE' });
  check('update_event useDefaultReminders true on an event without overrides: switches to defaults', rd4.ok && rd4.result.useDefaultReminders === true, rd4.ok ? rem(rd4.result) : rd4.error);
  const rd5 = await attempt(cal, 'update_event', { eventId: E1.id, overrideReminders: [{ method: 'email', minutes: 60 }], notificationLevel: 'NONE' });
  check('update_event overrideReminders from defaults: overrides set', rd5.ok && rd5.result.useDefaultReminders === false && rem(rd5.result).overrideReminders.some((r) => r.method === 'email' && r.minutes === 60), rd5.ok ? rem(rd5.result) : rd5.error);
  check('update_event: untouched description, location, visibility, colorId, and Meet kept',
    u1.description === E1.description && u1.location === E1.location && u1.visibility === 'private' && u1.colorId === '5' && JSON.stringify(u1.conferenceData) === JSON.stringify(E1.conferenceData),
    { description: u1.description, location: u1.location, visibility: u1.visibility, colorId: u1.colorId, conferenceUrl: u1.conferenceUrl });

  // ---- recurring R on A, then list_event_instances.
  const R = await call(cal, 'create_event', {
    summary: `${tag} R`,
    calendarId: A,
    startTime: '2027-01-04T15:00:00',
    endTime: '2027-01-04T15:30:00',
    timeZone: TZ,
    recurrenceData: ['RRULE:FREQ=DAILY;COUNT=3'],
    notificationLevel: 'NONE',
  });
  check('create_event recurrenceData: RRULE stored', (R.recurrence ?? []).includes('RRULE:FREQ=DAILY;COUNT=3'), R.recurrence);
  const inst = await call(cal, 'list_event_instances', { calendarId: A, eventId: R.id });
  check('list_event_instances: three instances of R', (inst.items ?? inst.events ?? []).length === 3, (inst.items ?? inst.events ?? []).map((i) => i.start));

  // ---- suggest_time: both calendars read; partial data refused.
  const stWin = { startTime: '2027-01-04T09:00:00-06:00', endTime: '2027-01-04T17:00:00-06:00', timeZone: TZ, durationMinutes: 30, preferences: { startHour: '09:00', endHour: '17:00', excludeWeekends: true, pageSize: 50 } };
  const stPrimary = await call(cal, 'suggest_time', { ...stWin, attendeeEmails: ['primary'] });
  const stBoth = await call(cal, 'suggest_time', { ...stWin, attendeeEmails: ['primary', A] });
  const e1Busy = ['2027-01-04T13:00:00-06:00', '2027-01-04T14:00:00-06:00'];
  const rBusy = ['2027-01-04T15:00:00-06:00', '2027-01-04T15:30:00-06:00'];
  check('suggest_time [primary]: no slot overlaps E1 (busy 13:00 to 14:00)', !stPrimary.timeSlots.some((s) => overlaps(s, ...e1Busy)));
  check('suggest_time [primary]: a slot overlaps R, which is only on A', stPrimary.timeSlots.some((s) => overlaps(s, ...rBusy)));
  check('suggest_time [primary, A]: no slot overlaps E1 or R', !stBoth.timeSlots.some((s) => overlaps(s, ...e1Busy) || overlaps(s, ...rBusy)));
  check('suggest_time: slots are 30 minutes inside 09:00 to 17:00', stBoth.timeSlots.length > 0 && stBoth.timeSlots.every((s) => s.durationMinutes === 30 && Date.parse(s.startTime) >= Date.parse(stWin.startTime) && Date.parse(s.endTime) <= Date.parse(stWin.endTime)));
  const stPartial = await attempt(cal, 'suggest_time', { ...stWin, attendeeEmails: ['primary', UNREADABLE] });
  check('suggest_time with an unreadable calendar refuses instead of proposing slots', !stPartial.ok && stPartial.error.includes(UNREADABLE) && /unavailable/i.test(stPartial.error), stPartial.error);

  // ---- respond_to_event as the self attendee.
  const rAcc = await call(cal, 'respond_to_event', { eventId: E1.id, responseStatus: 'accepted', responseComment: 'proof-267 accepted', notificationLevel: 'NONE' });
  const meA = (rAcc.attendees ?? []).find((a) => a.email === self);
  check('respond_to_event: self accepted with comment', meA?.responseStatus === 'accepted' && meA?.comment === 'proof-267 accepted', meA);
  const rTen = await call(cal, 'respond_to_event', { eventId: E1.id, responseStatus: 'tentative', notificationLevel: 'NONE' });
  check('respond_to_event: self tentative', (rTen.attendees ?? []).find((a) => a.email === self)?.responseStatus === 'tentative');
  check('respond_to_event: guest untouched', (rTen.attendees ?? []).some((a) => a.email === GUEST));

  // ---- update_event #2: remove the guest.
  const u2 = await call(cal, 'update_event', { eventId: E1.id, removedAttendeeEmails: [GUEST], notificationLevel: 'NONE' });
  check('update_event removedAttendeeEmails: guest gone, self kept', !(u2.attendees ?? []).some((a) => a.email === GUEST) && (u2.attendees ?? []).some((a) => a.email === self));

  // ---- patch_event: only the sent fields change.
  const p1 = await call(cal, 'patch_event', { eventId: E1.id, calendarId: 'primary', location: 'Oklahoma City, OK', extendedProperties: { private: { proof: '267' } }, sendUpdates: 'none' });
  check('patch_event: location set', p1.location === 'Oklahoma City, OK', { location: p1.location });
  log('observation', { name: 'patch_event extendedProperties.private written; the Event output projects no extendedProperties, so no operation reads it back', inOutput: JSON.stringify(p1).includes('"proof":"267"') });
  check('patch_event: summary, attachments, and Meet untouched', p1.summary === u2.summary && JSON.stringify(p1.attachments) === JSON.stringify(u2.attachments) && JSON.stringify(p1.conferenceData) === JSON.stringify(u2.conferenceData));

  // ---- all-day create and timed update (E2 on A).
  const E2 = await call(cal, 'create_event', { summary: `${tag} E2`, calendarId: A, startTime: '2027-01-06', endTime: '2027-01-07', allDay: true, notificationLevel: 'NONE' });
  check('create_event allDay: whole-date start and exclusive end', E2.start?.date === '2027-01-06' && E2.end?.date === '2027-01-07', { start: E2.start, end: E2.end });
  const E2t = await attempt(cal, 'update_event', { eventId: E2.id, calendarId: A, allDay: false, startTime: '2027-01-06T09:00:00', endTime: '2027-01-06T09:45:00', timeZone: TZ, notificationLevel: 'NONE' });
  check('update_event allDay false on an all-day event: timed in America/Chicago', E2t.ok && Date.parse(E2t.result.start?.dateTime) === Date.parse('2027-01-06T09:00:00-06:00') && !E2t.result.start?.date, E2t.ok ? { start: E2t.result.start, end: E2t.result.end } : E2t.error);
  const E2s = await attempt(cal, 'update_event', { eventId: E2.id, calendarId: A, startTime: '2027-01-08', endTime: '2027-01-09', allDay: true, notificationLevel: 'NONE' });
  check('update_event all-day to new all-day dates', E2s.ok && E2s.result.start?.date === '2027-01-08' && E2s.result.end?.date === '2027-01-09', E2s.ok ? { start: E2s.result.start, end: E2s.result.end } : E2s.error);
  const E3 = await call(cal, 'create_event', { summary: `${tag} E3`, calendarId: A, startTime: '2027-01-06T09:00:00', endTime: '2027-01-06T09:45:00', timeZone: TZ, notificationLevel: 'NONE' });
  check('create_event timed with local times and timeZone', Date.parse(E3.start?.dateTime) === Date.parse('2027-01-06T09:00:00-06:00'), { start: E3.start, end: E3.end });
  const E3d = await attempt(cal, 'update_event', { eventId: E3.id, calendarId: A, allDay: true, startTime: '2027-01-07', endTime: '2027-01-08', notificationLevel: 'NONE' });
  check('update_event allDay true on a timed event: whole dates', E3d.ok && E3d.result.start?.date === '2027-01-07' && E3d.result.end?.date === '2027-01-08' && !E3d.result.start?.dateTime, E3d.ok ? { start: E3d.result.start, end: E3d.result.end } : E3d.error);

  // ---- quick_add_event on A, then move_event to B.
  const Q = await call(cal, 'quick_add_event', { calendarId: A, text: 'proof-267 quick lunch January 5 2027 11am', sendUpdates: 'none' });
  check('quick_add_event: parsed into a timed event', Boolean(Q.start?.dateTime) && /proof-267/.test(Q.summary ?? ''), { summary: Q.summary, start: Q.start });
  const M = await call(cal, 'move_event', { calendarId: A, eventId: Q.id, destination: B, sendUpdates: 'none' });
  check('move_event: organizer is now B', M.organizer?.email === B, M.organizer);
  const onB = await call(cal, 'get_event', { calendarId: B, eventId: Q.id });
  check('move_event: event readable on B', onB.id === Q.id && onB.status === 'confirmed');

  // ---- event types on primary, in a window first confirmed empty.
  const probeWin = { startTime: '2027-01-03T02:00:00-06:00', endTime: '2027-01-03T06:00:00-06:00', timeZone: TZ };
  const empty = await call(cal, 'list_events', { ...probeWin, eventType: ['DEFAULT', 'OUT_OF_OFFICE', 'FOCUS_TIME', 'WORKING_LOCATION', 'BIRTHDAY', 'FROM_GMAIL'] });
  if (!check('primary has no events in the probe window (nothing to auto-decline)', (empty.events ?? []).length === 0, (empty.events ?? []).length)) {
    blocked.push('event-type probes skipped: probe window not empty');
  } else {
    const probes = [
      ['FOCUS_TIME', { startTime: '2027-01-03T03:00:00-06:00', endTime: '2027-01-03T03:30:00-06:00' }, /focus/i],
      ['OUT_OF_OFFICE', { startTime: '2027-01-03T03:30:00-06:00', endTime: '2027-01-03T04:00:00-06:00' }, /outofoffice|out_of_office/i],
      ['WORKING_LOCATION', { startTime: '2027-01-03T04:00:00-06:00', endTime: '2027-01-03T05:00:00-06:00', workingLocationProperties: { type: 'CUSTOM_LOCATION', customLocationLabel: 'proof-267 desk' } }, /workinglocation|working_location/i],
      ['BIRTHDAY', { startTime: '2027-01-03', endTime: '2027-01-04', allDay: true, recurrenceData: ['RRULE:FREQ=YEARLY'] }, /birthday/i],
    ];
    for (const [type, extra, re] of probes) {
      const r = await attempt(cal, 'create_event', { summary: `${tag} ${type}`, timeZone: TZ, eventType: type, notificationLevel: 'NONE', ...extra });
      if (!r.ok) {
        blocked.push(`create_event eventType ${type}: ${r.error}`);
        log('blocked', { type, error: r.error });
        continue;
      }
      created.primaryEvents.push(r.result.id);
      check(`create_event ${type}: stored with that type`, re.test(String(r.result.eventType)), { eventType: r.result.eventType, workingLocationProperties: r.result.workingLocationProperties });
      const day = { startTime: '2027-01-03T00:00:00-06:00', endTime: '2027-01-04T00:00:00-06:00', timeZone: TZ };
      const lt = await call(cal, 'list_events', { ...day, eventType: [type] });
      check(`list_events eventType [${type}] includes it`, ids(lt).includes(r.result.id));
      const ld = await call(cal, 'list_events', { ...day, eventType: ['DEFAULT'] });
      check(`list_events eventType [DEFAULT] excludes the ${type} event`, !ids(ld).includes(r.result.id));
    }
  }
} catch (e) {
  fails++;
  log('aborted', String(e?.message ?? e));
} finally {
  // ---- cleanup: delete every event explicitly and confirm cancelled, then the calendars, then the files.
  try {
    if (cal) {
      const confirmCancelled = async (calendarId, eventId) => {
        const d = await attempt(cal, 'delete_event', { calendarId, eventId, notificationLevel: 'NONE' });
        const g = await attempt(cal, 'get_event', { calendarId, eventId });
        check(`delete_event ${eventId} on ${calendarId === 'primary' ? 'primary' : 'a disposable calendar'}: status cancelled`, d.ok && g.ok && g.result.status === 'cancelled', g.ok ? g.result.status : g.error);
      };
      for (const id of created.primaryEvents) await confirmCancelled('primary', id);
      const [A, B] = created.calendars;
      for (const calendarId of [A, B].filter(Boolean)) {
        const list = await attempt(cal, 'list_events', { calendarId, startTime: '2027-01-01T00:00:00Z', endTime: '2027-02-01T00:00:00Z' });
        // Recurring R is listed as its instances; delete the series by its base id.
        const seen = new Set();
        for (const ev of list.ok ? (list.result.events ?? []) : []) {
          const id = ev.recurringEventId ?? ev.id;
          if (seen.has(id)) continue;
          seen.add(id);
          await confirmCancelled(calendarId, id);
        }
      }
      for (const calendarId of created.calendars) {
        const d = await attempt(cal, 'delete_calendar', { calendarId });
        check(`delete_calendar ${calendarId}`, d.ok, d.ok ? undefined : d.error);
      }
      const after = await attempt(cal, 'list_calendars', { pageSize: 250 });
      const afterIds = after.ok ? after.result.calendars.map((c) => c.id).sort() : [];
      check('list_calendars after cleanup: disposable calendars absent', created.calendars.every((id) => !afterIds.includes(id)));
      check('list_calendars after cleanup: equals the baseline', JSON.stringify(afterIds) === JSON.stringify(baselineIds), { before: baselineIds.length, after: afterIds.length });
    }
    if (drive) {
      for (const fileId of created.files) {
        const d = await attempt(drive, 'delete_file', { fileId });
        const g = await attempt(drive, 'get_file_metadata', { fileId });
        check(`delete_file ${fileId}: gone`, d.ok && !g.ok, g.ok ? 'still readable' : g.error);
      }
    }
  } catch (e) {
    fails++;
    log('cleanup error', String(e?.message ?? e));
  }
  log('blocked paths', blocked);
  log('verdict', { result: fails === 0 ? 'PASS' : 'FAIL', checksPassed: oks, checksFailed: fails });
  await cal?.client.close();
  await drive?.client.close();
  process.exit(fails === 0 ? 0 : 1);
}
