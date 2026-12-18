import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: calendar_v3.Params$Resource$Events$Import };

function fakeCalendar(captured: Captured, created: calendar_v3.Schema$Event): calendar_v3.Calendar {
  return {
    events: {
      import: async (params: calendar_v3.Params$Resource$Events$Import) => {
        captured.params = params;
        return { data: created };
      },
    },
  } as unknown as calendar_v3.Calendar;
}

describe('import_event', () => {
  const event = {
    iCalUID: 'meeting@example.com',
    start: { dateTime: '2026-06-10T09:00:00', timeZone: 'America/Chicago' },
    end: { dateTime: '2026-06-10T10:00:00', timeZone: 'America/Chicago' },
  };

  for (const key of ['iCalUID', 'start', 'end'] as const) {
    it(`requires ${key}`, () => {
      expect(schema.input.safeParse({ ...event, [key]: undefined }).success).toBe(false);
    });
  }

  it('imports the supplied UID and times and projects the assigned Google ID', async () => {
    const captured: Captured = {};
    const body = { ...event, summary: 'Planning' };
    const calendar = fakeCalendar(captured, { ...body, id: 'abc123' });
    const calendarId = 'team@example.com';
    const result = await handler(calendar, schema.input.parse({ calendarId, ...body }));
    expect(captured.params).toStrictEqual({ calendarId, requestBody: body });
    expect(schema.output.parse(result)).toMatchObject({
      id: 'abc123',
      summary: body.summary,
      start: event.start,
      end: event.end,
    });
  });

  it('imports all-day dates on the primary calendar by default', async () => {
    const captured: Captured = {};
    const body = {
      iCalUID: event.iCalUID,
      start: { date: '2026-06-10' },
      end: { date: '2026-06-11' },
    };
    const result = await handler(
      fakeCalendar(captured, { ...body, id: 'abc124' }),
      schema.input.parse(body),
    );
    expect(captured.params).toStrictEqual({ calendarId: 'primary', requestBody: body });
    schema.output.parse(result);
  });
});
