import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { eventCases } from '../../../lib/testing/calendar-event.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: calendar_v3.Params$Resource$Events$Insert };

function fakeCalendar(captured: Captured, data: calendar_v3.Schema$Event): calendar_v3.Calendar {
  return {
    events: {
      insert: async (params: calendar_v3.Params$Resource$Events$Insert) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as calendar_v3.Calendar;
}

describe('create_event', () => {
  for (const { name, data, expected } of eventCases) {
    it(`returns the ${name} event through the output schema`, async () => {
      const captured: Captured = {};
      const result = await handler(fakeCalendar(captured, data), {
        summary: 'Sync',
        startTime: '2026-06-15T09:00:00Z',
        endTime: '2026-06-15T10:00:00Z',
      });
      expect(captured).toEqual({
        params: {
          calendarId: 'primary',
          sendUpdates: 'none',
          requestBody: {
            summary: 'Sync',
            start: { dateTime: '2026-06-15T09:00:00Z' },
            end: { dateTime: '2026-06-15T10:00:00Z' },
          },
        },
      });
      expect(schema.output.parse(result)).toEqual(expected);
    });
  }

  it('creates a timed event on the primary calendar with no notifications by default', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeCalendar(captured, { id: 'E1', summary: 'Standup', status: 'confirmed' }),
      {
        summary: 'Standup',
        startTime: '2026-06-15T09:00:00-05:00',
        endTime: '2026-06-15T09:15:00-05:00',
      },
    );
    expect(captured.params).toEqual({
      calendarId: 'primary',
      sendUpdates: 'none',
      requestBody: {
        summary: 'Standup',
        start: { dateTime: '2026-06-15T09:00:00-05:00' },
        end: { dateTime: '2026-06-15T09:15:00-05:00' },
      },
    });
    expect(result).toMatchObject({ id: 'E1', summary: 'Standup', status: 'confirmed' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('builds the all-day date forms when allDay is set, keeping the time zone', async () => {
    const captured: Captured = {};
    await handler(fakeCalendar(captured, { id: 'E2' }), {
      summary: 'Conference',
      startTime: '2026-06-15T00:00:00Z',
      endTime: '2026-06-17T00:00:00Z',
      allDay: true,
      timeZone: 'America/Chicago',
    });
    expect(captured.params?.requestBody).toEqual({
      summary: 'Conference',
      start: { date: '2026-06-15', timeZone: 'America/Chicago' },
      end: { date: '2026-06-17', timeZone: 'America/Chicago' },
    });
  });

  it('passes the documented optional fields through to the REST body', async () => {
    const captured: Captured = {};
    const result = await handler(fakeCalendar(captured, { id: 'E3' }), {
      summary: 'Planning',
      startTime: '2026-06-15T13:00:00Z',
      endTime: '2026-06-15T14:00:00Z',
      attendeeEmails: ['a@example.com', 'b@example.com'],
      recurrenceData: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
      calendarId: 'team@example.com',
      description: 'Quarterly planning. <b>Bring numbers.</b>',
      location: 'Norman, OK',
      notificationLevel: 'ALL',
      visibility: 'private',
      colorId: '7',
      eventLabelId: 'L1',
      eventLabelVersion: 1,
    });
    expect(captured.params).toEqual({
      calendarId: 'team@example.com',
      sendUpdates: 'all',
      eventLabelVersion: 1,
      requestBody: {
        summary: 'Planning',
        description: 'Quarterly planning. <b>Bring numbers.</b>',
        location: 'Norman, OK',
        start: { dateTime: '2026-06-15T13:00:00Z' },
        end: { dateTime: '2026-06-15T14:00:00Z' },
        attendees: [{ email: 'a@example.com' }, { email: 'b@example.com' }],
        recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
        visibility: 'private',
        colorId: '7',
        eventLabelId: 'L1',
      },
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('replaces the default reminders when overrideReminders is set', async () => {
    const captured: Captured = {};
    await handler(fakeCalendar(captured, { id: 'E4' }), {
      summary: 'Dentist',
      startTime: '2026-06-15T15:00:00Z',
      endTime: '2026-06-15T16:00:00Z',
      overrideReminders: [
        { method: 'popup', minutes: 10 },
        { method: 'email', minutes: 60 },
      ],
    });
    expect(captured.params?.requestBody?.reminders).toEqual({
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: 10 },
        { method: 'email', minutes: 60 },
      ],
    });
  });

  it('mints a Google Meet link via a conference create request', async () => {
    const captured: Captured = {};
    await handler(fakeCalendar(captured, { id: 'E5' }), {
      summary: 'Sync',
      startTime: '2026-06-15T17:00:00Z',
      endTime: '2026-06-15T17:30:00Z',
      addGoogleMeetUrl: true,
    });
    expect(captured.params?.conferenceDataVersion).toBe(1);
    expect(captured.params?.requestBody?.conferenceData).toEqual({
      createRequest: {
        requestId: expect.any(String),
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      },
    });
  });

  it('attaches an existing Meet URL, which wins over addGoogleMeetUrl', async () => {
    const captured: Captured = {};
    await handler(fakeCalendar(captured, { id: 'E6' }), {
      summary: 'Sync',
      startTime: '2026-06-15T17:00:00Z',
      endTime: '2026-06-15T17:30:00Z',
      addGoogleMeetUrl: true,
      googleMeetUrl: 'https://meet.google.com/abc-defg-hij',
    });
    expect(captured.params?.conferenceDataVersion).toBe(1);
    expect(captured.params?.requestBody?.conferenceData).toEqual({
      entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' }],
    });
  });
});

describe('GA event creation', () => {
  const input = {
    summary: 'Sync',
    startTime: '2026-06-15T09:00:00Z',
    endTime: '2026-06-15T10:00:00Z',
  };
  const body = {
    summary: 'Sync',
    start: { dateTime: input.startTime },
    end: { dateTime: input.endTime },
  };
  const defaults = { calendarId: 'primary', sendUpdates: 'none' };

  it('combines structured and legacy guests and returns the rich event', async () => {
    const captured: Captured = {};
    const rich = eventCases.find(({ name }) => name === 'rich');
    if (!rich?.data.workingLocationProperties) throw new Error('Missing rich event fixture');
    const guest = {
      email: 'a@example.com',
      displayName: 'A',
      resource: false,
      additionalGuests: 0,
      responseStatus: 'needsAction',
    };
    const result = await handler(
      fakeCalendar(captured, rich.data),
      schema.input.parse({
        ...input,
        attendees: [{ ...guest, optionalAttendee: false }],
        attendeeEmails: ['A@example.com', 'b@example.com'],
        attachments: rich.expected.attachments,
        guestPermissions: rich.expected.guestPermissions,
        availability: 'AVAILABILITY_FREE',
        useDefaultReminders: false,
        eventType: 'WORKING_LOCATION',
        workingLocationProperties: rich.expected.workingLocationProperties,
      }),
    );
    expect(captured.params).toStrictEqual({
      ...defaults,
      supportsAttachments: true,
      requestBody: {
        ...body,
        attendees: [{ ...guest, optional: false }, { email: 'b@example.com' }],
        attachments: [{ fileUrl: 'https://example.com/file', title: 'Brief' }],
        guestsCanInviteOthers: false,
        guestsCanModify: true,
        guestsCanSeeOtherGuests: false,
        transparency: 'transparent',
        visibility: 'public',
        reminders: { useDefault: false },
        eventType: 'workingLocation',
        workingLocationProperties: rich.data.workingLocationProperties,
      },
    });
    expect(schema.output.parse(result)).toEqual(rich.expected);
  });

  for (const [fields, expected] of [
    [{ eventType: 'DEFAULT' }, { eventType: 'default' }],
    [
      { useDefaultReminders: true, availability: 'AVAILABILITY_BUSY' },
      { reminders: { useDefault: true }, transparency: 'opaque' },
    ],
    [
      { useDefaultReminders: false, overrideReminders: [] },
      { reminders: { useDefault: false, overrides: [] } },
    ],
    [
      { eventType: 'WORKING_LOCATION' },
      {
        eventType: 'workingLocation',
        visibility: 'public',
        transparency: 'transparent',
        workingLocationProperties: { type: 'homeOffice', homeOffice: {} },
      },
    ],
    [
      {
        eventType: 'WORKING_LOCATION',
        workingLocationProperties: { type: 'CUSTOM_LOCATION', customLocationLabel: 'Library' },
      },
      {
        eventType: 'workingLocation',
        visibility: 'public',
        transparency: 'transparent',
        workingLocationProperties: { type: 'customLocation', customLocation: { label: 'Library' } },
      },
    ],
    [
      { eventType: 'FOCUS_TIME' },
      { eventType: 'focusTime', focusTimeProperties: {}, transparency: 'opaque' },
    ],
    [
      { eventType: 'OUT_OF_OFFICE' },
      { eventType: 'outOfOffice', outOfOfficeProperties: {}, transparency: 'opaque' },
    ],
    [
      {
        eventType: 'EVENT_TYPE_UNSPECIFIED',
        availability: 'AVAILABILITY_UNSPECIFIED',
        notificationLevel: 'NOTIFICATION_LEVEL_UNSPECIFIED',
      },
      { eventType: 'default', transparency: 'opaque' },
    ],
  ] satisfies [object, calendar_v3.Schema$Event][]) {
    it(`translates ${JSON.stringify(fields)}`, async () => {
      const captured: Captured = {};
      const result = await handler(
        fakeCalendar(captured, { id: 'E' }),
        schema.input.parse({ ...input, ...fields }),
      );
      expect(captured.params).toStrictEqual({ ...defaults, requestBody: { ...body, ...expected } });
      expect(schema.output.parse(result)).toEqual({ id: 'E' });
    });
  }

  it('creates an annual all-day birthday', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeCalendar(captured, { id: 'B' }),
      schema.input.parse({
        summary: 'Birthday',
        eventType: 'BIRTHDAY',
        allDay: true,
        startTime: '2026-06-15',
        endTime: '2026-06-16',
        recurrenceData: ['RRULE:FREQ=YEARLY'],
      }),
    );
    expect(captured.params).toStrictEqual({
      ...defaults,
      requestBody: {
        summary: 'Birthday',
        eventType: 'birthday',
        visibility: 'private',
        transparency: 'transparent',
        start: { date: '2026-06-15' },
        end: { date: '2026-06-16' },
        recurrence: ['RRULE:FREQ=YEARLY'],
      },
    });
    expect(schema.output.parse(result)).toEqual({ id: 'B' });
  });

  it('rejects incompatible fields before inserting', async () => {
    const captured: Captured = {};
    for (const fields of [
      { useDefaultReminders: true, overrideReminders: [{ method: 'email', minutes: 10 }] },
      { eventType: 'WORKING_LOCATION', workingLocationProperties: { type: 'CUSTOM_LOCATION' } },
      {
        eventType: 'WORKING_LOCATION',
        workingLocationProperties: {
          type: 'OFFICE_LOCATION',
          officeLocation: {},
          customLocationLabel: 'Other',
        },
      },
      { workingLocationProperties: { type: 'HOME_OFFICE' } },
      { eventType: 'FOCUS_TIME', allDay: true },
    ]) {
      await expect(
        handler(fakeCalendar(captured, {}), schema.input.parse({ ...input, ...fields })),
      ).rejects.toThrow();
    }
    expect(captured).toEqual({});
  });

  it('requires writable nested fields and creatable event types', () => {
    for (const fields of [
      { attendees: [{ displayName: 'Guest' }] },
      { attendees: [{ email: 'a@example.com', self: true }] },
      { attachments: [{ title: 'Brief' }] },
      { overrideReminders: [{ minutes: 10 }] },
      { eventType: 'FROM_GMAIL' },
      { workingLocationProperties: { timeZone: 'UTC' } },
    ])
      expect(schema.input.safeParse({ ...input, ...fields }).success).toBe(false);
  });
});
