import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: calendar_v3.Params$Resource$Acl$List };

function fakeCalendar(captured: Captured, data: calendar_v3.Schema$Acl): calendar_v3.Calendar {
  return {
    acl: {
      list: async (params: calendar_v3.Params$Resource$Acl$List) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as calendar_v3.Calendar;
}

function fakeCalendarPages(...pages: calendar_v3.Schema$Acl[]): {
  calendar: calendar_v3.Calendar;
  calls: calendar_v3.Params$Resource$Acl$List[];
} {
  const calls: calendar_v3.Params$Resource$Acl$List[] = [];
  const calendar = {
    acl: {
      list: async (params: calendar_v3.Params$Resource$Acl$List) => {
        calls.push(params);
        return { data: pages[calls.length - 1] ?? {} };
      },
    },
  } as unknown as calendar_v3.Calendar;
  return { calendar, calls };
}

describe('list_acl_rules', () => {
  it('lists the primary calendar by default and projects each rule', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeCalendar(captured, {
        items: [
          {
            etag: '"1"',
            kind: 'calendar#aclRule',
            id: 'user:someone@example.com',
            role: 'writer',
            scope: { type: 'user', value: 'someone@example.com' },
          },
        ],
        nextPageToken: 'page-2',
      }),
      {},
    );
    expect(captured.params).toEqual({ calendarId: 'primary' });
    expect(result).toEqual({
      rules: [
        {
          id: 'user:someone@example.com',
          role: 'writer',
          scope: { type: 'user', value: 'someone@example.com' },
        },
      ],
      nextPageToken: 'page-2',
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('passes the calendar, paging, and showDeleted through', async () => {
    const captured: Captured = {};
    await handler(fakeCalendar(captured, {}), {
      calendarId: 'team@example.com',
      maxResults: 50,
      pageToken: 'page-2',
      showDeleted: true,
    });
    expect(captured.params).toEqual({
      calendarId: 'team@example.com',
      maxResults: 50,
      pageToken: 'page-2',
      showDeleted: true,
    });
  });

  it('returns an empty list when the calendar has no rules', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, {}), {});
    expect(result).toEqual({ rules: [], nextPageToken: undefined });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('reads a calendar in full, then resumes from the final sync token across pages', async () => {
    const calendarId = 'team@example.com';
    const writer = {
      id: 'user:someone@example.com',
      role: 'writer',
      scope: { type: 'user', value: 'someone@example.com' },
    } as const;
    const reader = {
      id: 'user:other@example.com',
      role: 'reader',
      scope: { type: 'user', value: 'other@example.com' },
    } as const;
    const revoked = { ...writer, role: 'none' } as const;
    const promoted = { ...reader, role: 'owner' } as const;
    const { calendar, calls } = fakeCalendarPages(
      { items: [writer], nextPageToken: 'page-2' },
      { items: [reader], nextSyncToken: 'sync-1' },
      { items: [revoked], nextPageToken: 'delta-2' },
      { items: [promoted], nextSyncToken: 'sync-2' },
    );

    const full = { calendarId, maxResults: 1 };
    const first = schema.output.parse(await handler(calendar, schema.input.parse(full)));
    expect(first).toEqual({ rules: [writer], nextPageToken: 'page-2' });
    const last = schema.output.parse(
      await handler(calendar, schema.input.parse({ ...full, pageToken: first.nextPageToken })),
    );
    expect(last).toEqual({ rules: [reader], nextSyncToken: 'sync-1' });

    const delta = { ...full, syncToken: last.nextSyncToken };
    const deltaFirst = schema.output.parse(await handler(calendar, schema.input.parse(delta)));
    expect(deltaFirst).toEqual({ rules: [revoked], nextPageToken: 'delta-2' });
    const deltaLast = schema.output.parse(
      await handler(
        calendar,
        schema.input.parse({ ...delta, pageToken: deltaFirst.nextPageToken }),
      ),
    );
    expect(deltaLast).toEqual({ rules: [promoted], nextSyncToken: 'sync-2' });

    expect(calls).toStrictEqual([
      { calendarId, maxResults: 1 },
      { calendarId, maxResults: 1, pageToken: 'page-2' },
      { calendarId, maxResults: 1, syncToken: 'sync-1' },
      { calendarId, maxResults: 1, syncToken: 'sync-1', pageToken: 'delta-2' },
    ]);
  });

  it('resumes the primary calendar and returns a fresh token when nothing changed', async () => {
    const { calendar, calls } = fakeCalendarPages({ nextSyncToken: 'sync-2' });
    const delta = schema.output.parse(
      await handler(calendar, schema.input.parse({ syncToken: 'sync-1', showDeleted: true })),
    );
    expect(calls).toStrictEqual([
      { calendarId: 'primary', showDeleted: true, syncToken: 'sync-1' },
    ]);
    expect(delta).toEqual({ rules: [], nextSyncToken: 'sync-2' });
  });

  it('sends an explicit showDeleted false on a read without a sync token', async () => {
    const { calendar, calls } = fakeCalendarPages({});
    await handler(calendar, schema.input.parse({ showDeleted: false }));
    expect(calls).toStrictEqual([{ calendarId: 'primary', showDeleted: false }]);
  });

  it('allows a sync token alone or with showDeleted true and rejects showDeleted false', () => {
    const syncToken = 'sync-1';
    expect(schema.input.parse({ syncToken })).toEqual({ syncToken });
    expect(schema.input.parse({ syncToken, showDeleted: true })).toEqual({
      syncToken,
      showDeleted: true,
    });
    const rejected = schema.input.safeParse({ syncToken, showDeleted: false });
    expect(rejected.success).toBe(false);
    expect(rejected.error?.issues).toEqual([
      expect.objectContaining({
        path: ['showDeleted'],
        message: 'Omit showDeleted or set it to true when using syncToken.',
      }),
    ]);
  });
});
