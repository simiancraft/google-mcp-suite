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
});
