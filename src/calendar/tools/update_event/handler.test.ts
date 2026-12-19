import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { eventCases } from '../../../lib/testing/calendar-event.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = {
  getParams?: calendar_v3.Params$Resource$Events$Get;
  patchParams?: calendar_v3.Params$Resource$Events$Patch;
};

function fakeCalendar(
  captured: Captured,
  options: { current?: calendar_v3.Schema$Event; patched?: calendar_v3.Schema$Event },
): calendar_v3.Calendar {
  return {
    events: {
      get: async (params: calendar_v3.Params$Resource$Events$Get) => {
        expect(captured.getParams).toBeUndefined();
        captured.getParams = params;
        return { data: options.current ?? {} };
      },
      patch: async (params: calendar_v3.Params$Resource$Events$Patch) => {
        captured.patchParams = params;
        return { data: options.patched ?? { id: 'E1' } };
      },
    },
  } as unknown as calendar_v3.Calendar;
}

describe('update_event', () => {
  for (const { name, data, expected } of eventCases) {
    it(`returns the ${name} event through the output schema`, async () => {
      const captured: Captured = {};
      const result = await handler(fakeCalendar(captured, { patched: data }), {
        eventId: 'E1',
        summary: 'Sync',
      });
      expect(captured).toEqual({
        patchParams: {
          calendarId: 'primary',
          eventId: 'E1',
          sendUpdates: 'none',
          requestBody: { summary: 'Sync' },
        },
      });
      expect(schema.output.parse(result)).toEqual(expected);
    });
  }

  it('patches only the given fields, without reading the event', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeCalendar(captured, { patched: { id: 'E1', summary: 'New title' } }),
      { eventId: 'E1', summary: 'New title' },
    );
    expect(captured.getParams).toBeUndefined();
    expect(captured.patchParams).toEqual({
      calendarId: 'primary',
      eventId: 'E1',
      sendUpdates: 'none',
      requestBody: { summary: 'New title' },
    });
    expect(result).toMatchObject({ id: 'E1', summary: 'New title' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('builds timed start and end forms from the new times', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, {}), {
      eventId: 'E1',
      startTime: '2026-06-15T09:00:00-05:00',
      endTime: '2026-06-15T10:00:00-05:00',
    });
    schema.output.parse(result);
    expect(captured.patchParams?.requestBody).toEqual({
      start: { dateTime: '2026-06-15T09:00:00-05:00', date: null },
      end: { dateTime: '2026-06-15T10:00:00-05:00', date: null },
    });
  });

  it('adds attendees to the current guest list', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeCalendar(captured, { current: { attendees: [{ email: 'a@example.com' }] } }),
      { eventId: 'E1', addedAttendeeEmails: ['b@example.com'] },
    );
    schema.output.parse(result);
    expect(captured.getParams).toEqual({ calendarId: 'primary', eventId: 'E1' });
    expect(captured.patchParams?.requestBody).toEqual({
      attendees: [{ email: 'a@example.com' }, { email: 'b@example.com' }],
    });
  });

  it('removes attendees from the current guest list', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeCalendar(captured, {
        current: { attendees: [{ email: 'a@example.com' }, { email: 'b@example.com' }] },
      }),
      { eventId: 'E1', removedAttendeeEmails: ['b@example.com'] },
    );
    schema.output.parse(result);
    expect(captured.patchParams?.requestBody).toEqual({
      attendees: [{ email: 'a@example.com' }],
    });
  });

  it('applies adds and removes together against an explicit calendar', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeCalendar(captured, {
        current: { attendees: [{ email: 'a@example.com' }, { email: 'b@example.com' }] },
      }),
      {
        eventId: 'E1',
        calendarId: 'team@example.com',
        addedAttendeeEmails: ['c@example.com'],
        removedAttendeeEmails: ['a@example.com'],
      },
    );
    schema.output.parse(result);
    expect(captured.getParams).toEqual({ calendarId: 'team@example.com', eventId: 'E1' });
    expect(captured.patchParams).toStrictEqual({
      sendUpdates: 'none',
      calendarId: 'team@example.com',
      eventId: 'E1',
      requestBody: { attendees: [{ email: 'b@example.com' }, { email: 'c@example.com' }] },
    });
  });

  it('treats a missing guest list as empty when applying deltas', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, { current: {} }), {
      eventId: 'E1',
      addedAttendeeEmails: ['b@example.com'],
    });
    schema.output.parse(result);
    expect(captured.patchParams?.requestBody).toEqual({
      attendees: [{ email: 'b@example.com' }],
    });
  });

  it('replaces all reminders when overrideReminders is set', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, {}), {
      eventId: 'E1',
      overrideReminders: [{ method: 'email', minutes: 30 }],
    });
    schema.output.parse(result);
    expect(captured.patchParams?.requestBody).toEqual({
      reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 30 }] },
    });
  });

  it('mints a Google Meet link via a conference create request', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, {}), {
      eventId: 'E1',
      addGoogleMeetUrl: true,
    });
    schema.output.parse(result);
    expect(captured.patchParams?.conferenceDataVersion).toBe(1);
    expect(captured.patchParams?.requestBody?.conferenceData).toEqual({
      createRequest: {
        requestId: expect.any(String),
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      },
    });
  });

  it('attaches an existing Meet URL, which wins over addGoogleMeetUrl', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, {}), {
      eventId: 'E1',
      addGoogleMeetUrl: true,
      googleMeetUrl: 'https://meet.google.com/abc-defg-hij',
    });
    schema.output.parse(result);
    expect(captured.patchParams?.conferenceDataVersion).toBe(1);
    expect(captured.patchParams?.requestBody?.conferenceData).toEqual({
      entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' }],
    });
  });

  it('passes the remaining documented fields through with the mapped notification level', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, { patched: { id: 'E2' } }), {
      eventId: 'E2',
      description: 'Updated agenda.',
      location: 'Norman, OK',
      notificationLevel: 'EXTERNAL_ONLY',
      visibility: 'public',
      colorId: '3',
      eventLabelId: 'L1',
      eventLabelVersion: 1,
    });
    expect(captured.patchParams).toEqual({
      calendarId: 'primary',
      eventId: 'E2',
      sendUpdates: 'externalOnly',
      eventLabelVersion: 1,
      requestBody: {
        description: 'Updated agenda.',
        location: 'Norman, OK',
        visibility: 'public',
        colorId: '3',
        eventLabelId: 'L1',
      },
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('merges both lists from one snapshot and preserves the rich response', async () => {
    const captured: Captured = {};
    const guest = {
      email: 'stay@example.com',
      responseStatus: 'accepted',
      comment: 'Yes',
      optional: true,
    };
    const room = { resource: true, displayName: 'Room A' };
    const file = {
      fileUrl: 'https://files/keep',
      title: 'Notes',
      fileId: 'F1',
      mimeType: 'text/plain',
    };
    const added = { fileUrl: 'https://files/new', title: 'Agenda' };
    const current = {
      attendees: [guest, room, { email: 'drop@example.com' }],
      attachments: [file, { fileUrl: 'https://files/drop' }],
    };
    const rich = eventCases.find((entry) => entry.name === 'rich');
    if (!rich) throw new Error('Missing rich Event fixture.');
    const calendar = fakeCalendar(captured, { current, patched: rich.data });
    const result = await handler(
      calendar,
      schema.input.parse({
        calendarId: 'team',
        eventId: 'E1',
        addedAttendees: [
          { email: 'new@example.com', optionalAttendee: false, additionalGuests: 2 },
          { email: 'STAY@example.com' },
        ],
        addedAttendeeEmails: ['NEW@example.com', 'extra@example.com'],
        removedAttendeeEmails: ['DROP@example.com'],
        addedAttachments: [added, { fileUrl: file.fileUrl }],
        removedAttachmentFileUrls: ['https://files/drop'],
        guestPermissions: { guestsCanSeeGuests: false, guestsCanModify: true },
        availability: 'AVAILABILITY_FREE',
        notificationLevel: 'ALL',
      }),
    );
    expect(captured).toStrictEqual({
      getParams: { calendarId: 'team', eventId: 'E1' },
      patchParams: {
        calendarId: 'team',
        eventId: 'E1',
        sendUpdates: 'all',
        supportsAttachments: true,
        requestBody: {
          attendees: [
            guest,
            room,
            { email: 'new@example.com', optional: false, additionalGuests: 2 },
            { email: 'extra@example.com' },
          ],
          attachments: [file, added],
          guestsCanSeeOtherGuests: false,
          guestsCanModify: true,
          transparency: 'transparent',
        },
      },
    });
    expect(schema.output.parse(result)).toEqual(rich.expected);
  });

  const ids = { calendarId: 'primary', eventId: 'E1' };
  const patch = { ...ids, sendUpdates: 'none' };
  for (const [name, input, requestBody] of [
    [
      'restore defaults and clear the overrides a patch would otherwise keep',
      { useDefaultReminders: true },
      { reminders: { useDefault: true, overrides: [] } },
    ],
    [
      'disable reminders and clear the overrides a patch would otherwise keep',
      { useDefaultReminders: false },
      { reminders: { useDefault: false, overrides: [] } },
    ],
    [
      'clear overrides',
      { overrideReminders: [] },
      { reminders: { useDefault: false, overrides: [] } },
    ],
    [
      'skip empty deltas',
      {
        addedAttachments: [],
        removedAttendeeEmails: [],
        availability: 'AVAILABILITY_UNSPECIFIED',
        notificationLevel: 'NOTIFICATION_LEVEL_UNSPECIFIED',
      },
      { transparency: 'opaque' },
    ],
    [
      'change only the end',
      { endTime: '2026-05-01T10:00:00', timeZone: 'America/Chicago' },
      { end: { dateTime: '2026-05-01T10:00:00', date: null, timeZone: 'America/Chicago' } },
    ],
    [
      'switch to all-day with exclusive dates, clearing the timed form',
      { startTime: '2026-05-01T00:00:00Z', endTime: '2026-05-03', allDay: true },
      {
        start: { date: '2026-05-01', dateTime: null },
        end: { date: '2026-05-03', dateTime: null },
      },
    ],
    [
      'switch to timed bounds, clearing the all-day form',
      {
        startTime: '2026-05-01T10:00:00',
        endTime: '2026-05-01T11:00:00',
        allDay: false,
        timeZone: 'Europe/Paris',
      },
      {
        start: { dateTime: '2026-05-01T10:00:00', date: null, timeZone: 'Europe/Paris' },
        end: { dateTime: '2026-05-01T11:00:00', date: null, timeZone: 'Europe/Paris' },
      },
    ],
  ] satisfies [string, object, calendar_v3.Schema$Event][]) {
    it(name, async () => {
      const captured: Captured = {};
      const result = await handler(
        fakeCalendar(captured, {}),
        schema.input.parse({ eventId: 'E1', ...input }),
      );
      expect(captured).toStrictEqual({ patchParams: { ...patch, requestBody } });
      schema.output.parse(result);
    });
  }

  it('supports removing the last attachment without rewriting attendees', async () => {
    const captured: Captured = {};
    const fileUrl = 'https://files/last';
    const result = await handler(
      fakeCalendar(captured, { current: { attachments: [{ fileUrl }] } }),
      { eventId: 'E1', removedAttachmentFileUrls: [fileUrl] },
    );
    expect(captured).toStrictEqual({
      getParams: ids,
      patchParams: { ...patch, supportsAttachments: true, requestBody: { attachments: [] } },
    });
    schema.output.parse(result);
  });

  const timed = {
    start: { dateTime: '2026-01-01T10:00:00Z' },
    end: { dateTime: '2026-01-01T11:00:00Z' },
  };
  const timeZone = 'America/Chicago';
  for (const [name, current, input, requestBody] of [
    [
      'preserves elapsed duration across a clock change',
      timed,
      { startTime: '2026-03-08T01:30:00', timeZone },
      {
        start: { dateTime: '2026-03-08T01:30:00', date: null, timeZone },
        end: { dateTime: '2026-03-08T08:30:00.000Z', date: null, timeZone },
      },
    ],
    [
      'moves a two-day event',
      { start: { date: '2026-01-01' }, end: { date: '2026-01-03' } },
      { startTime: '2026-02-28' },
      {
        start: { date: '2026-02-28', dateTime: null },
        end: { date: '2026-03-02', dateTime: null },
      },
    ],
    [
      'changes only the zone',
      timed,
      { timeZone },
      { start: { ...timed.start, timeZone }, end: { ...timed.end, timeZone } },
    ],
  ] as const) {
    it(name, async () => {
      const captured: Captured = {};
      const result = await handler(fakeCalendar(captured, { current }), {
        eventId: 'E1',
        ...input,
      });
      expect(captured).toStrictEqual({ getParams: ids, patchParams: { ...patch, requestBody } });
      schema.output.parse(result);
    });
  }

  for (const [name, current, input, message] of [
    ['missing bounds for a zone change', {}, { timeZone }, 'without event bounds'],
    [
      'a move from timed to date-only without an end',
      timed,
      { startTime: '2026-06-01' },
      'both times',
    ],
    ['a local move without a zone', timed, { startTime: '2026-06-01T10:00:00' }, 'timeZone'],
    [
      'a nonexistent local start during spring forward',
      timed,
      { startTime: '2026-03-08T02:30:00', timeZone },
      'explicit offset',
    ],
  ] as const) {
    it(`rejects ${name} before patching`, async () => {
      const captured: Captured = {};
      await expect(
        handler(fakeCalendar(captured, { current }), { eventId: 'E1', ...input }),
      ).rejects.toThrow(message);
      expect(captured).toStrictEqual({ getParams: ids });
    });
  }

  it('rejects conflicting reminders, incomplete conversions, and truncated guest lists before patching', async () => {
    const captured: Captured = {};
    const calendar = fakeCalendar(captured, { current: { attendeesOmitted: true } });
    await expect(
      handler(calendar, { eventId: 'E1', useDefaultReminders: true, overrideReminders: [] }),
    ).rejects.toThrow('overrideReminders');
    await expect(
      handler(calendar, { eventId: 'E1', allDay: true, endTime: '2026-05-01' }),
    ).rejects.toThrow('both');
    await expect(
      handler(calendar, { eventId: 'E1', addedAttendees: [{ email: 'new@example.com' }] }),
    ).rejects.toThrow('incomplete');
    expect(captured).toStrictEqual({ getParams: ids });
  });
});
