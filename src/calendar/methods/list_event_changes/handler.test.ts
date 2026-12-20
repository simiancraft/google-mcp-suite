import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeCalendar(...pages: calendar_v3.Schema$Events[]) {
  const calls: calendar_v3.Params$Resource$Events$List[] = [];
  const calendar = {
    events: {
      list: async (params: calendar_v3.Params$Resource$Events$List) => {
        calls.push(params);
        return { data: pages.shift() };
      },
    },
  } as unknown as calendar_v3.Calendar;
  return { calendar, calls };
}

describe('list_event_changes', () => {
  const updatedMin = '2026-06-15T09:00:00-05:00';

  it('preserves the timestamp filter and explicit false values', async () => {
    const { calendar, calls } = fakeCalendar({});
    const args = {
      calendarId: 'team@example.com',
      updatedMin,
      showDeleted: false,
      singleEvents: false,
    };
    const result = await handler(calendar, schema.input.parse(args));
    expect(calls).toStrictEqual([args]);
    expect(schema.output.parse(result)).toEqual({ events: [] });
  });

  it('pages through a full read and resumes with the final token, including sparse cancellations', async () => {
    const { calendar, calls } = fakeCalendar(
      {
        items: [{ id: 'E1' }],
        nextPageToken: 'page2',
        defaultReminders: [{ method: 'popup', minutes: 10 }],
      },
      { items: [{ id: 'E2' }], nextSyncToken: 'sync1' },
      { items: [{ id: 'E1', status: 'cancelled' }], nextSyncToken: 'sync2' },
    );
    const args = { maxResults: 1, singleEvents: true, showDeleted: true };
    const first = schema.output.parse(await handler(calendar, args));
    expect(first.nextSyncToken).toBeUndefined();
    expect(first.defaultReminders).toEqual([{ method: 'popup', minutes: 10 }]);
    const last = schema.output.parse(
      await handler(calendar, { ...args, pageToken: first.nextPageToken }),
    );
    expect(last.nextPageToken).toBeUndefined();
    const delta = schema.output.parse(
      await handler(calendar, schema.input.parse({ ...args, syncToken: last.nextSyncToken })),
    );
    const params = { calendarId: 'primary', ...args };
    expect(calls).toStrictEqual([
      params,
      { ...params, pageToken: 'page2' },
      { ...params, syncToken: 'sync1' },
    ]);
    expect(delta.events).toEqual([expect.objectContaining({ id: 'E1', status: 'cancelled' })]);
    expect(delta.nextSyncToken).toBe('sync2');
  });

  it('keeps the original sync token while paging through changes', async () => {
    const { calendar, calls } = fakeCalendar({ nextPageToken: 'more' }, { nextSyncToken: 'sync2' });
    const args = { syncToken: 'sync1', singleEvents: false };
    const first = schema.output.parse(await handler(calendar, args));
    expect(first.nextSyncToken).toBeUndefined();
    const last = schema.output.parse(
      await handler(calendar, schema.input.parse({ ...args, pageToken: first.nextPageToken })),
    );
    expect(calls).toStrictEqual([
      { calendarId: 'primary', ...args },
      { calendarId: 'primary', ...args, pageToken: 'more' },
    ]);
    expect(last).toEqual({ events: [], nextSyncToken: 'sync2' });
  });

  it('allows a sync token alone and rejects incompatible filters', () => {
    const syncToken = 'sync1';
    expect(schema.input.parse({ syncToken })).toEqual({ syncToken });
    expect(schema.input.safeParse({ syncToken, updatedMin }).success).toBe(false);
    expect(schema.input.safeParse({ syncToken, showDeleted: false }).success).toBe(false);
  });
});
