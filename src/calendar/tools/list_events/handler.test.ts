import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { eventCases } from '../../../lib/testing/calendar-event.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

const defaultTypes = ['default', 'outOfOffice', 'focusTime', 'fromGmail'];

type Captured = { params?: calendar_v3.Params$Resource$Events$List };

function fakeCalendar(captured: Captured, data: calendar_v3.Schema$Events): calendar_v3.Calendar {
  return {
    events: {
      list: async (params: calendar_v3.Params$Resource$Events$List) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as calendar_v3.Calendar;
}

describe('list_events', () => {
  for (const { name, data, expected } of eventCases) {
    it(`returns the ${name} event through the output schema`, async () => {
      const captured: Captured = {};
      const result = await handler(fakeCalendar(captured, { items: [data] }), {});
      expect(captured).toEqual({
        params: { calendarId: 'primary', maxResults: 250, eventTypes: defaultTypes },
      });
      expect(schema.output.parse(result).events).toEqual([expected]);
    });
  }

  it('lists with the documented defaults: primary calendar, 250 events, stable order', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeCalendar(captured, {
        summary: 'Work',
        timeZone: 'America/Chicago',
        items: [{ id: 'E1', summary: 'Standup' }],
      }),
      {},
    );
    expect(captured.params).toEqual({
      calendarId: 'primary',
      maxResults: 250,
      eventTypes: defaultTypes,
    });
    expect(result.summary).toBe('Work');
    expect(result.timeZone).toBe('America/Chicago');
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ id: 'E1', summary: 'Standup' });
    expect(result.defaultReminders).toBeUndefined();
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('passes the documented filters through to the REST params', async () => {
    const captured: Captured = {};
    const args = schema.input.parse({
      eventType: ['DEFAULT', 'FOCUS_TIME'],
      orderBy: 'startTimeDesc',
      calendarId: 'team@example.com',
      pageSize: 10,
      pageToken: 'P1',
      startTime: '2026-06-01T00:00:00Z',
      endTime: '2026-06-30T00:00:00Z',
      timeZone: 'Europe/Zurich',
      fullText: 'standup',
    });
    const result = await handler(
      fakeCalendar(captured, {
        items: [
          { id: 'E1', eventType: 'default' },
          { id: 'E2', eventType: 'focusTime' },
        ],
        nextPageToken: 'P2',
      }),
      args,
    );
    expect(schema.output.parse(result)).toMatchObject({
      events: [
        { id: 'E2', eventType: 'focusTime' },
        { id: 'E1', eventType: 'default' },
      ],
      nextPageToken: 'P2',
    });
    expect(captured.params).toEqual({
      calendarId: 'team@example.com',
      orderBy: 'startTime',
      singleEvents: true,
      eventTypes: ['default', 'focusTime'],
      maxResults: 10,
      pageToken: 'P1',
      timeMin: '2026-06-01T00:00:00Z',
      timeMax: '2026-06-30T00:00:00Z',
      timeZone: 'Europe/Zurich',
      q: 'standup',
    });
  });

  for (const [name, input, expected] of [
    [
      'maps the remaining GA types',
      {
        eventType: [
          'EVENT_TYPE_UNSPECIFIED',
          'OUT_OF_OFFICE',
          'FROM_GMAIL',
          'BIRTHDAY',
          'WORKING_LOCATION',
        ],
      },
      ['default', 'outOfOffice', 'fromGmail', 'birthday', 'workingLocation'],
    ],
    [
      'supports deprecated REST names',
      { eventTypeFilter: ['birthday', 'workingLocation'] },
      ['birthday', 'workingLocation'],
    ],
    [
      'prefers eventType',
      { eventType: ['FOCUS_TIME'], eventTypeFilter: ['birthday'] },
      ['focusTime'],
    ],
    [
      'uses GA defaults for an empty eventType',
      { eventType: [], eventTypeFilter: ['birthday'] },
      defaultTypes,
    ],
    ['uses GA defaults for an empty legacy filter', { eventTypeFilter: [] }, defaultTypes],
  ] as const) {
    it(name, async () => {
      const captured: Captured = {};
      const result = await handler(fakeCalendar(captured, {}), schema.input.parse(input));
      expect(captured.params).toEqual({
        calendarId: 'primary',
        maxResults: 250,
        eventTypes: [...expected],
      });
      expect(schema.output.parse(result).events).toEqual([]);
    });
  }

  it('rejects unknown types and mixed vocabularies', () => {
    for (const input of [
      { eventType: ['UNKNOWN'] },
      { eventType: ['focusTime'] },
      { eventTypeFilter: ['FOCUS_TIME'] },
    ]) {
      expect(schema.input.safeParse(input).success).toBe(false);
    }
  });

  it('omits the REST orderBy for the explicit default ordering', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, {}), { orderBy: 'default' });
    expect(schema.output.parse(result).events).toEqual([]);
    expect(captured.params).toEqual({
      calendarId: 'primary',
      maxResults: 250,
      eventTypes: defaultTypes,
    });
  });

  it('orders by start time ascending, expanding recurring events', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, { items: [{ id: 'E1' }, { id: 'E2' }] }), {
      orderBy: 'startTime',
    });
    expect(captured.params).toEqual({
      calendarId: 'primary',
      maxResults: 250,
      eventTypes: defaultTypes,
      orderBy: 'startTime',
      singleEvents: true,
    });
    expect(schema.output.parse(result).events.map((event) => event.id)).toEqual(['E1', 'E2']);
  });

  it('serves startTimeDesc by reversing the ascending page', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, { items: [{ id: 'E1' }, { id: 'E2' }] }), {
      orderBy: 'startTimeDesc',
    });
    expect(captured.params).toEqual({
      calendarId: 'primary',
      maxResults: 250,
      eventTypes: defaultTypes,
      orderBy: 'startTime',
      singleEvents: true,
    });
    expect(schema.output.parse(result).events.map((event) => event.id)).toEqual(['E2', 'E1']);
  });

  it('maps lastModified onto the REST updated ordering, without expansion', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, {}), { orderBy: 'lastModified' });
    expect(captured.params).toStrictEqual({
      calendarId: 'primary',
      maxResults: 250,
      eventTypes: defaultTypes,
      orderBy: 'updated',
    });
    expect(schema.output.parse(result).events).toEqual([]);
  });

  it('projects the calendar metadata, default reminders, and page token', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeCalendar(captured, {
        summary: null,
        description: 'The team calendar',
        updated: '2026-06-09T12:00:00Z',
        accessRole: 'owner',
        defaultReminders: [{ method: 'email', minutes: 10 }],
        nextPageToken: 'N1',
      }),
      {},
    );
    expect(result).toEqual({
      description: 'The team calendar',
      updated: '2026-06-09T12:00:00Z',
      accessRole: 'owner',
      defaultReminders: [{ method: 'email', minutes: 10 }],
      events: [],
      nextPageToken: 'N1',
    });
    expect(result.summary).toBeUndefined();
    expect(() => schema.output.parse(result)).not.toThrow();
  });
});
