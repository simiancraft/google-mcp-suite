import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeCalendar(data: calendar_v3.Schema$Channel) {
  const calls: calendar_v3.Params$Resource$Calendarlist$Watch[] = [];
  const calendar = {
    calendarList: {
      watch: async (params: calendar_v3.Params$Resource$Calendarlist$Watch) => {
        calls.push(params);
        return { data };
      },
    },
  } as unknown as calendar_v3.Calendar;
  return { calendar, calls };
}

const channelId = '01234567-89ab-cdef-0123-456789abcdef';
const address = 'https://hooks.example.com/calendar-list';

describe('watch_calendar_entries', () => {
  it('sends the webhook channel as the body, apart from the calendar-list filters', async () => {
    const { calendar, calls } = fakeCalendar({
      kind: 'api#channel',
      id: channelId,
      resourceId: 'o3hgv1538sdjfh',
      resourceUri: 'https://www.googleapis.com/calendar/v3/users/me/calendarList',
      token: 'target=list',
      expiration: '1426325213000',
    });
    const result = await handler(
      calendar,
      schema.input.parse({
        minAccessRole: 'writer',
        showDeleted: true,
        showHidden: true,
        showOwnOrganizationOnly: false,
        channelId,
        address,
        token: 'target=list',
        ttl: 3600,
      }),
    );
    expect(calls).toStrictEqual([
      {
        minAccessRole: 'writer',
        showDeleted: true,
        showHidden: true,
        showOwnOrganizationOnly: false,
        requestBody: {
          id: channelId,
          type: 'web_hook',
          address,
          token: 'target=list',
          params: { ttl: '3600' },
        },
      },
    ]);
    expect(schema.output.parse(result)).toStrictEqual({
      id: channelId,
      resourceId: 'o3hgv1538sdjfh',
      resourceUri: 'https://www.googleapis.com/calendar/v3/users/me/calendarList',
      token: 'target=list',
      expiration: '1426325213000',
    });
  });

  it('watches the whole list with only the required channel fields', async () => {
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

  it('takes no calendarId and no list paging, and no role of none', () => {
    for (const extra of [
      { calendarId: 'primary' },
      { maxResults: 10 },
      { pageToken: 'page-2' },
      { syncToken: 'sync-1' },
      { minAccessRole: 'none' },
    ]) {
      expect(schema.input.safeParse({ channelId, address, ...extra }).success).toBe(false);
    }
  });

  it('rejects an address that is not an HTTPS URL', () => {
    const parsed = schema.input.safeParse({ channelId, address: 'http://hooks.example.com/list' });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(['address']);
    expect(parsed.error?.issues[0]?.message).toBe('address must be an HTTPS URL (https://...).');
  });
});
