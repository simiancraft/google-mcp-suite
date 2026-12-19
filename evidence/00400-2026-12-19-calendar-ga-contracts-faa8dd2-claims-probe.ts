// Exercise the behaviors that the new COVERAGE and README sentences describe
// for get_event, delete_event, respond_to_event, and list_calendars, through
// the server's own call path (callOperation: input validation, the handler,
// then output validation), against a hand-rolled stub client that records
// what would be sent to Google.
//
// Run from the repository root:  bun claims-probe.ts
// No network and no account: the stub answers every Google call.
import type { calendar_v3 } from '@googleapis/calendar';
import { tools } from './src/calendar/tools/registry.js';
import { callOperation } from './src/lib/server.js';

type Call = { method: string; params: unknown };

function stub(calls: Call[], event: unknown): calendar_v3.Calendar {
  const record = (method: string, data: unknown) => (params: unknown) => {
    calls.push({ method, params });
    return Promise.resolve({ data });
  };
  return {
    events: {
      get: record('events.get', event),
      delete: record('events.delete', undefined),
      patch: record('events.patch', event),
    },
    calendarList: { list: record('calendarList.list', { items: [] }) },
  } as unknown as calendar_v3.Calendar;
}

const restEvent = {
  id: 'E1',
  status: 'tentative',
  visibility: 'confidential',
  transparency: 'transparent',
  eventType: 'focusTime',
  hangoutLink: 'https://meet.google.com/abc-defg-hij',
  attendees: [{ email: 'guest@example.com', responseStatus: 'needsAction' }],
  reminders: {
    useDefault: false,
    overrides: [
      { method: 'sms', minutes: 5 },
      { method: 'popup', minutes: 10 },
    ],
  },
};

const cases: [string, string, Record<string, unknown>, unknown][] = [
  ['get_event, calendarId omitted, REST event with confidential visibility, an sms reminder, and no self attendee', 'get_event', { eventId: 'E1' }, restEvent],
  ['get_event, eventId omitted', 'get_event', {}, restEvent],
  ['delete_event, result is the event read before removal', 'delete_event', { eventId: 'E1' }, restEvent],
  ['respond_to_event, account not on the guest list', 'respond_to_event', { eventId: 'E1', responseStatus: 'accepted' }, restEvent],
  ['respond_to_event, responseStatus needsAction (not on the page)', 'respond_to_event', { eventId: 'E1', responseStatus: 'needsAction' }, restEvent],
  ['respond_to_event, responseStatus omitted', 'respond_to_event', { eventId: 'E1' }, restEvent],
  ['list_calendars, pageSize 250', 'list_calendars', { pageSize: 250 }, restEvent],
  ['list_calendars, pageSize 251', 'list_calendars', { pageSize: 251 }, restEvent],
];

for (const [label, name, args, event] of cases) {
  const calls: Call[] = [];
  const result = await callOperation(tools, stub(calls, event), name, args);
  const sent = calls.map((call) => `${call.method} ${JSON.stringify(call.params)}`);
  console.log(`# ${label}`);
  console.log(`  arguments: ${JSON.stringify(args)}`);
  console.log(
    `  result:    ${result.isError ? 'isError' : 'ok'} ${result.isError ? JSON.stringify((result.content[0] as { text: string }).text) : JSON.stringify(result.structuredContent)}`,
  );
  console.log(`  sent to Google:${sent.length === 0 ? ' (nothing)' : ''}`);
  for (const line of sent) console.log(`    ${line}`);
}
