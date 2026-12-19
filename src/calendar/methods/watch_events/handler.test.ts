import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeCalendar(data: calendar_v3.Schema$Channel) {
  const calls: calendar_v3.Params$Resource$Events$Watch[] = [];
  const calendar = {
    events: {
      watch: async (params: calendar_v3.Params$Resource$Events$Watch) => {
        calls.push(params);
        return { data };
      },
    },
  } as unknown as calendar_v3.Calendar;
  return { calendar, calls };
}

const channelId = '01234567-89ab-cdef-0123-456789abcdef';
const address = 'https://hooks.example.com/calendar';

describe('watch_events', () => {
  it('sends the webhook channel as the body, apart from the calendar and its filters', async () => {
    const { calendar, calls } = fakeCalendar({
      kind: 'api#channel',
      id: channelId,
      resourceId: 'o3hgv1538sdjfh',
      resourceUri: 'https://www.googleapis.com/calendar/v3/calendars/team@example.com/events',
      token: 'target=team',
      expiration: '1426325213000',
    });
    const result = await handler(
      calendar,
      schema.input.parse({
        calendarId: 'team@example.com',
        eventTypes: ['default', 'focusTime'],
        channelId,
        address,
        token: 'target=team',
        ttl: 3600,
      }),
    );
    expect(calls).toStrictEqual([
      {
        calendarId: 'team@example.com',
        eventTypes: ['default', 'focusTime'],
        requestBody: {
          id: channelId,
          type: 'web_hook',
          address,
          token: 'target=team',
          params: { ttl: '3600' },
        },
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({
      id: channelId,
      resourceId: 'o3hgv1538sdjfh',
      resourceUri: 'https://www.googleapis.com/calendar/v3/calendars/team@example.com/events',
      token: 'target=team',
      expiration: '1426325213000',
    });
  });

  it('watches the primary calendar with only the required channel fields', async () => {
    const { calendar, calls } = fakeCalendar({ id: channelId, resourceId: 'o3hgv1538sdjfh' });
    const result = await handler(calendar, schema.input.parse({ channelId, address }));
    expect(calls).toStrictEqual([
      { calendarId: 'primary', requestBody: { id: channelId, type: 'web_hook', address } },
    ]);
    expect(schema.output.parse(result)).toEqual({ id: channelId, resourceId: 'o3hgv1538sdjfh' });
  });

  it('keeps the caller channel ID when the response omits its identifiers', async () => {
    const { calendar } = fakeCalendar({});
    const result = await handler(calendar, { channelId, address });
    expect(schema.output.parse(result)).toEqual({ id: channelId, resourceId: '' });
  });

  it('rejects an address that is not an HTTPS URL', () => {
    for (const bad of [
      'http://hooks.example.com/calendar',
      'hooks.example.com/calendar',
      'https:hooks.example.com',
      'https://',
      'ftp://hooks.example.com/calendar',
    ]) {
      const parsed = schema.input.safeParse({ channelId, address: bad });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.path).toEqual(['address']);
      expect(parsed.error?.issues[0]?.message).toBe('address must be an HTTPS URL (https://...).');
    }
  });

  it('requires a channel ID and an address, within the documented limits', () => {
    expect(schema.input.safeParse({ address }).success).toBe(false);
    expect(schema.input.safeParse({ channelId }).success).toBe(false);
    expect(schema.input.safeParse({ channelId: '', address }).success).toBe(false);
    expect(schema.input.safeParse({ channelId: 'c'.repeat(65), address }).success).toBe(false);
    expect(schema.input.safeParse({ channelId, address, token: 't'.repeat(257) }).success).toBe(
      false,
    );
    expect(schema.input.safeParse({ channelId, address, ttl: 0 }).success).toBe(false);
    expect(schema.input.safeParse({ channelId, address, eventTypes: ['meeting'] }).success).toBe(
      false,
    );
    expect(
      schema.input.safeParse({ channelId: 'c'.repeat(64), address, token: 't'.repeat(256), ttl: 1 })
        .success,
    ).toBe(true);
  });
});
