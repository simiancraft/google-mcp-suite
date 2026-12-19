import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeCalendar(data: calendar_v3.Schema$Channel) {
  const calls: calendar_v3.Params$Resource$Settings$Watch[] = [];
  const calendar = {
    settings: {
      watch: async (params: calendar_v3.Params$Resource$Settings$Watch) => {
        calls.push(params);
        return { data };
      },
    },
  } as unknown as calendar_v3.Calendar;
  return { calendar, calls };
}

const channelId = '01234567-89ab-cdef-0123-456789abcdef';
const address = 'https://hooks.example.com/calendar-settings';

describe('watch_settings', () => {
  it('sends the webhook channel as the body and nothing beside it', async () => {
    const { calendar, calls } = fakeCalendar({
      kind: 'api#channel',
      id: channelId,
      resourceId: 'o3hgv1538sdjfh',
      resourceUri: 'https://www.googleapis.com/calendar/v3/users/me/settings',
      token: 'target=settings',
      expiration: '1426325213000',
    });
    const result = await handler(
      calendar,
      schema.input.parse({ channelId, address, token: 'target=settings', ttl: 3600 }),
    );
    expect(calls).toStrictEqual([
      {
        requestBody: {
          id: channelId,
          type: 'web_hook',
          address,
          token: 'target=settings',
          params: { ttl: '3600' },
        },
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({
      id: channelId,
      resourceId: 'o3hgv1538sdjfh',
      resourceUri: 'https://www.googleapis.com/calendar/v3/users/me/settings',
      token: 'target=settings',
      expiration: '1426325213000',
    });
  });

  it('watches with only the required channel fields', async () => {
    const { calendar, calls } = fakeCalendar({ id: channelId, resourceId: 'o3hgv1538sdjfh' });
    const result = await handler(calendar, schema.input.parse({ channelId, address }));
    expect(calls).toStrictEqual([{ requestBody: { id: channelId, type: 'web_hook', address } }]);
    expect(schema.output.parse(result)).toEqual({ id: channelId, resourceId: 'o3hgv1538sdjfh' });
  });

  it('keeps the caller channel ID when the response omits its identifiers', async () => {
    const { calendar } = fakeCalendar({});
    const result = await handler(calendar, { channelId, address });
    expect(schema.output.parse(result)).toEqual({ id: channelId, resourceId: '' });
  });

  it('takes no calendarId and no list paging', () => {
    for (const extra of [
      { calendarId: 'primary' },
      { maxResults: 10 },
      { pageToken: 'page-2' },
      { syncToken: 'sync-1' },
    ]) {
      expect(schema.input.safeParse({ channelId, address, ...extra }).success).toBe(false);
    }
  });

  it('rejects an address that is not an HTTPS URL', () => {
    const parsed = schema.input.safeParse({ channelId, address: 'http://hooks.example.com/s' });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(['address']);
    expect(parsed.error?.issues[0]?.message).toBe('address must be an HTTPS URL (https://...).');
  });
});
