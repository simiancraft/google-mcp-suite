import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: calendar_v3.Params$Resource$Calendars$Patch };

function fakeCalendar(captured: Captured, data: calendar_v3.Schema$Calendar): calendar_v3.Calendar {
  return {
    calendars: {
      patch: async (params: calendar_v3.Params$Resource$Calendars$Patch) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as calendar_v3.Calendar;
}

describe('update_calendar', () => {
  it('replaces the label list and returns generated IDs', async () => {
    const captured: Captured = {};
    const label = { name: 'Travel', backgroundColor: '#039be5' };
    const labelProperties = { eventLabels: [label] };
    const assigned = { ...label, id: '58e91681-9d2a-42c9-b721-90fa2f111605' };
    const result = await handler(
      fakeCalendar(captured, { id: 'C1', labelProperties: { eventLabels: [assigned] } }),
      schema.input.parse({ calendarId: 'C1', labelProperties }),
    );
    expect(captured.params).toEqual({ calendarId: 'C1', requestBody: { labelProperties } });
    expect(schema.output.parse(result).labelProperties?.eventLabels).toEqual([assigned]);
  });

  it('preserves an explicit empty list to clear labels', async () => {
    const captured: Captured = {};
    const labelProperties = { eventLabels: [] };
    const result = await handler(fakeCalendar(captured, { id: 'C1', labelProperties: {} }), {
      calendarId: 'C1',
      labelProperties,
    });
    expect(captured.params).toEqual({ calendarId: 'C1', requestBody: { labelProperties } });
    expect(schema.output.parse(result).labelProperties).toEqual(labelProperties);
  });

  it('replaces or clears working hours as a whole', async () => {
    for (const workingHours of [
      {
        workingHoursEnabled: true,
        availableTimes: [
          { dayOfWeek: 'monday' as const, periodStart: 540, periodEnd: 720 },
          { dayOfWeek: 'monday' as const, periodStart: 780, periodEnd: 1020 },
        ],
      },
      { workingHoursEnabled: false },
      { workingHoursEnabled: false, availableTimes: [] },
    ]) {
      const captured: Captured = {};
      const result = await handler(
        fakeCalendar(captured, { id: 'C1', workingHours }),
        schema.input.parse({ workingHours }),
      );
      expect(captured.params).toEqual({ calendarId: 'primary', requestBody: { workingHours } });
      expect(schema.output.parse(result).workingHours).toEqual(workingHours);
    }
  });

  it('rejects incomplete or inconsistent working hours', () => {
    const period = { dayOfWeek: 'monday' as const, periodStart: 540, periodEnd: 1020 };
    for (const workingHours of [
      { availableTimes: [period] },
      { workingHoursEnabled: true },
      { workingHoursEnabled: true, availableTimes: [] },
      { workingHoursEnabled: false, availableTimes: [period] },
      { workingHoursEnabled: true, availableTimes: [{ dayOfWeek: 'monday' }] },
    ]) {
      expect(schema.input.safeParse({ workingHours }).success).toBe(false);
    }
  });

  it('patches only the given fields on the primary calendar by default', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, { id: 'primary-id', summary: 'Renamed' }), {
      summary: 'Renamed',
    });
    expect(captured.params).toEqual({
      calendarId: 'primary',
      requestBody: { summary: 'Renamed' },
    });
    expect(result).toMatchObject({ id: 'primary-id', summary: 'Renamed' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('patches an explicit calendar with the full field set', async () => {
    const captured: Captured = {};
    await handler(fakeCalendar(captured, { id: 'C1' }), {
      calendarId: 'team@example.com',
      summary: 'Team',
      description: 'Shared calendar',
      location: 'Norman, OK',
      timeZone: 'America/Chicago',
    });
    expect(captured.params).toEqual({
      calendarId: 'team@example.com',
      requestBody: {
        summary: 'Team',
        description: 'Shared calendar',
        location: 'Norman, OK',
        timeZone: 'America/Chicago',
      },
    });
  });
});
