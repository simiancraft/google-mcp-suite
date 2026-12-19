import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: calendar_v3.Params$Resource$Calendarlist$List };

function fakeCalendar(
  captured: Captured,
  data: calendar_v3.Schema$CalendarList,
): calendar_v3.Calendar {
  return {
    calendarList: {
      list: async (params: calendar_v3.Params$Resource$Calendarlist$List) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as calendar_v3.Calendar;
}

function pagedCalendar(
  requests: calendar_v3.Params$Resource$Calendarlist$List[],
  pages: calendar_v3.Schema$CalendarList[],
): calendar_v3.Calendar {
  return {
    calendarList: {
      list: async (params: calendar_v3.Params$Resource$Calendarlist$List) => {
        const data = pages[requests.length];
        requests.push(params);
        return { data };
      },
    },
  } as unknown as calendar_v3.Calendar;
}

describe('list_calendar_entries', () => {
  it('projects per-user fields for a page in one request', async () => {
    const captured: Captured = {};
    const primary = {
      id: 'home',
      summary: 'Home',
      summaryOverride: 'My calendar',
      primary: true,
      selected: true,
      accessRole: 'owner',
      colorId: '3',
      backgroundColor: '#0088aa',
      foregroundColor: '#ffffff',
      defaultReminders: [{ method: 'popup', minutes: 10 }],
    };
    const shared = { id: 'work', accessRole: 'writerWithoutPrivateAccess', selected: false };
    const result = await handler(
      fakeCalendar(captured, {
        items: [{ ...primary, etag: 'ignored' }, shared],
        nextPageToken: 'next',
      }),
      {},
    );
    expect(captured.params).toStrictEqual({});
    expect(result).toEqual({ entries: [primary, shared], nextPageToken: 'next' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('forwards paging and filters and distinguishes hidden and deleted entries', async () => {
    const captured: Captured = {};
    const args = {
      maxResults: 250,
      pageToken: 'next',
      minAccessRole: 'writerWithoutPrivateAccess',
      showDeleted: true,
      showHidden: true,
      showOwnOrganizationOnly: false,
    };
    const items = [
      { id: 'hidden', hidden: true },
      { id: 'removed', deleted: true },
    ];
    const result = await handler(fakeCalendar(captured, { items }), schema.input.parse(args));
    expect(captured.params).toStrictEqual(args);
    expect(result).toEqual({ entries: items });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('handles an empty organization-only response', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, {}), { showOwnOrganizationOnly: true });
    expect(captured.params).toStrictEqual({ showOwnOrganizationOnly: true });
    expect(result).toEqual({ entries: [] });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('rejects invalid page sizes and the ACL-only none role', () => {
    for (const args of [{ maxResults: 0 }, { maxResults: 251 }, { minAccessRole: 'none' }]) {
      expect(schema.input.safeParse(args).success).toBe(false);
    }
  });

  it('resumes a full read with a paginated delta from its final sync token', async () => {
    const requests: calendar_v3.Params$Resource$Calendarlist$List[] = [];
    const hidden = { id: 'hidden', hidden: true };
    const removed = { id: 'removed', deleted: true };
    const renamed = { id: 'work', summaryOverride: 'Office' };
    const calendar = pagedCalendar(requests, [
      { items: [{ id: 'home', primary: true }], nextPageToken: 'full-2' },
      { items: [{ id: 'work' }], nextSyncToken: 'sync-1' },
      { items: [hidden, removed], nextPageToken: 'delta-2' },
      { items: [renamed], nextSyncToken: 'sync-2' },
      { nextSyncToken: 'sync-3' },
    ]);
    const read = async (args: unknown) => {
      const result = await handler(calendar, schema.input.parse(args));
      expect(() => schema.output.parse(result)).not.toThrow();
      return result;
    };

    const fullFirst = await read({});
    const fullLast = await read({ pageToken: fullFirst.nextPageToken });
    const deltaFirst = await read({ syncToken: fullLast.nextSyncToken });
    const deltaLast = await read({
      syncToken: fullLast.nextSyncToken,
      pageToken: deltaFirst.nextPageToken,
    });
    const emptyDelta = await read({ syncToken: deltaLast.nextSyncToken });

    expect(requests).toStrictEqual([
      {},
      { pageToken: 'full-2' },
      { syncToken: 'sync-1' },
      { syncToken: 'sync-1', pageToken: 'delta-2' },
      { syncToken: 'sync-2' },
    ]);
    expect(fullFirst).toEqual({
      entries: [{ id: 'home', primary: true }],
      nextPageToken: 'full-2',
    });
    expect(fullLast).toEqual({ entries: [{ id: 'work' }], nextSyncToken: 'sync-1' });
    expect(deltaFirst).toEqual({ entries: [hidden, removed], nextPageToken: 'delta-2' });
    expect(deltaLast).toEqual({ entries: [renamed], nextSyncToken: 'sync-2' });
    expect(emptyDelta).toEqual({ entries: [], nextSyncToken: 'sync-3' });
    expect(fullFirst.nextSyncToken).toBeUndefined();
    expect(deltaFirst.nextSyncToken).toBeUndefined();
  });

  it('rejects each option that conflicts with syncToken', () => {
    const conflicts = [
      { minAccessRole: 'reader' },
      { showOwnOrganizationOnly: true },
      { showOwnOrganizationOnly: false },
      { showDeleted: false },
      { showHidden: false },
    ];
    for (const conflict of conflicts) {
      const parsed = schema.input.safeParse({ syncToken: 'sync-1', ...conflict });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues.map((issue) => issue.path)).toEqual([Object.keys(conflict)]);
      expect(schema.input.safeParse(conflict).success).toBe(true);
    }
  });

  it('forwards syncToken with paging and explicit true flags', async () => {
    const captured: Captured = {};
    const args = {
      syncToken: 'sync-1',
      pageToken: 'delta-2',
      maxResults: 50,
      showDeleted: true,
      showHidden: true,
    };
    const result = await handler(fakeCalendar(captured, {}), schema.input.parse(args));
    expect(captured.params).toStrictEqual(args);
    expect(result).toEqual({ entries: [] });
  });

  it('forwards explicit false flags on a read without syncToken', async () => {
    const captured: Captured = {};
    const args = { showDeleted: false, showHidden: false, showOwnOrganizationOnly: false };
    await handler(fakeCalendar(captured, {}), schema.input.parse(args));
    expect(captured.params).toStrictEqual(args);
  });
});
