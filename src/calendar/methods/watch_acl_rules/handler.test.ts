import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeCalendar(data: calendar_v3.Schema$Channel) {
  const calls: calendar_v3.Params$Resource$Acl$Watch[] = [];
  const calendar = {
    acl: {
      watch: async (params: calendar_v3.Params$Resource$Acl$Watch) => {
        calls.push(params);
        return { data };
      },
    },
  } as unknown as calendar_v3.Calendar;
  return { calendar, calls };
}

const channelId = '01234567-89ab-cdef-0123-456789abcdef';
const address = 'https://hooks.example.com/calendar-sharing';

describe('watch_acl_rules', () => {
  it('sends the webhook channel as the body, apart from the calendar', async () => {
    const { calendar, calls } = fakeCalendar({
      kind: 'api#channel',
      id: channelId,
      resourceId: 'o3hgv1538sdjfh',
      resourceUri: 'https://www.googleapis.com/calendar/v3/calendars/team@example.com/acl',
      token: 'target=team-sharing',
      expiration: '1426325213000',
    });
    const result = await handler(
      calendar,
      schema.input.parse({
        calendarId: 'team@example.com',
        channelId,
        address,
        token: 'target=team-sharing',
        ttl: 3600,
      }),
    );
    expect(calls).toStrictEqual([
      {
        calendarId: 'team@example.com',
        requestBody: {
          id: channelId,
          type: 'web_hook',
          address,
          token: 'target=team-sharing',
          params: { ttl: '3600' },
        },
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({
      id: channelId,
      resourceId: 'o3hgv1538sdjfh',
      resourceUri: 'https://www.googleapis.com/calendar/v3/calendars/team@example.com/acl',
      token: 'target=team-sharing',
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

  it('refuses a non-HTTPS address and the acl.list parameters the page does not document', () => {
    const bad = schema.input.safeParse({ channelId, address: 'http://hooks.example.com/sharing' });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.path).toEqual(['address']);
    for (const extra of [{ showDeleted: true }, { syncToken: 'token' }, { maxResults: 10 }]) {
      expect(schema.input.safeParse({ channelId, address, ...extra }).success).toBe(false);
    }
    expect(schema.input.safeParse({ address }).success).toBe(false);
    expect(schema.input.safeParse({ channelId }).success).toBe(false);
  });
});
