// Drive the server's own call path (callOperation: input validation, the
// handler, then output validation) for the three corrected tools, against a
// hand-rolled stub client that records what would be sent to Google.
//
// Run from the repository root:  bun call-probe.ts
// No network and no account: the stub answers every Google call.
import type { calendar_v3 } from '@googleapis/calendar';
import { callOperation } from './src/lib/server.js';
import { tools } from './src/calendar/tools/registry.js';

type Call = { method: string; params: unknown };

function stub(calls: Call[]): calendar_v3.Calendar {
  const event = { id: 'E1', status: 'confirmed', attendees: [{ email: 'me@example.com', self: true }] };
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
    calendarList: {
      list: record('calendarList.list', {
        items: [{ id: 'c1', summary: 'Work', description: 'Team', timeZone: 'UTC', location: 'HQ', accessRole: 'owner' }],
      }),
    },
  } as unknown as calendar_v3.Calendar;
}

const cases: [string, string, Record<string, unknown>][] = [
  ['delete_event, level omitted', 'delete_event', { eventId: 'E1' }],
  ['delete_event, NOTIFICATION_LEVEL_UNSPECIFIED', 'delete_event', { eventId: 'E1', notificationLevel: 'NOTIFICATION_LEVEL_UNSPECIFIED' }],
  ['delete_event, ALL', 'delete_event', { eventId: 'E1', notificationLevel: 'ALL' }],
  ['delete_event, unlisted level SOME', 'delete_event', { eventId: 'E1', notificationLevel: 'SOME' }],
  ['respond_to_event, level omitted', 'respond_to_event', { eventId: 'E1', responseStatus: 'accepted' }],
  ['respond_to_event, NOTIFICATION_LEVEL_UNSPECIFIED', 'respond_to_event', { eventId: 'E1', responseStatus: 'accepted', notificationLevel: 'NOTIFICATION_LEVEL_UNSPECIFIED' }],
  ['respond_to_event, EXTERNAL_ONLY', 'respond_to_event', { eventId: 'E1', responseStatus: 'accepted', notificationLevel: 'EXTERNAL_ONLY' }],
  ['respond_to_event, unlisted level SOME', 'respond_to_event', { eventId: 'E1', responseStatus: 'accepted', notificationLevel: 'SOME' }],
  ['list_calendars', 'list_calendars', {}],
];

for (const [label, name, args] of cases) {
  const calls: Call[] = [];
  const result = await callOperation(tools, stub(calls), name, args);
  const sent = calls.map((call) => `${call.method} ${JSON.stringify(call.params)}`);
  console.log(`# ${label}`);
  console.log(`  arguments: ${JSON.stringify(args)}`);
  console.log(`  result:    ${result.isError ? 'isError' : 'ok'} ${result.isError ? JSON.stringify((result.content[0] as { text: string }).text) : JSON.stringify(result.structuredContent)}`);
  console.log(`  sent to Google: ${sent.length === 0 ? '(nothing; rejected before the handler ran)' : ''}`);
  for (const line of sent) console.log(`    ${line}`);
}
