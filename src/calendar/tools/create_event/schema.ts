import { z } from 'zod';
import { Event, EventLabelVersion, WorkingLocationProperties } from '../../entities/Event.js';
import { AttachmentInput, AttendeeInput, eventWriteFields } from '../../entities/EventWrite.js';
import { NotificationLevel } from '../../entities/NotificationLevel.js';

export const schema = {
  input: z.strictObject({
    summary: z.string().describe('Title of the event.'),
    startTime: z.string().describe('The start time of the event, formatted as per ISO 8601.'),
    endTime: z.string().describe('The end time of the event, formatted as per ISO 8601.'),
    attendeeEmails: z
      .array(z.string())
      .optional()
      .meta({ deprecated: true })
      .describe('Deprecated. Use attendees. Only addresses missing from attendees are added.'),
    attendees: z.array(AttendeeInput).optional().describe('Guests and resources to invite.'),
    attachments: z.array(AttachmentInput).optional().describe('Files to attach by URL.'),
    ...eventWriteFields,
    eventType: z
      .enum([
        'EVENT_TYPE_UNSPECIFIED',
        'DEFAULT',
        'OUT_OF_OFFICE',
        'FOCUS_TIME',
        'WORKING_LOCATION',
        'BIRTHDAY',
      ])
      .optional()
      .describe(
        'Immutable event type. Unspecified means DEFAULT. Focus time and out of office require timed events. Birthdays are annual all-day events.',
      ),
    workingLocationProperties: WorkingLocationProperties.omit({ timeZone: true })
      .extend({
        officeLocation: WorkingLocationProperties.shape.officeLocation
          .unwrap()
          .strict()
          .optional()
          .describe('Office location details.'),
      })
      .strict()
      .optional()
      .describe(
        'Only for WORKING_LOCATION. Provide customLocationLabel for CUSTOM_LOCATION or officeLocation for OFFICE_LOCATION. Defaults to home.',
      ),
    recurrenceData: z
      .array(z.string())
      .optional()
      .describe('The recurrence data of the event, as RRULE, RDATE, or EXDATE lines per RFC 5545.'),
    calendarId: z
      .string()
      .optional()
      .describe(
        "The calendar ID to create the event on. The default is the user's primary calendar.",
      ),
    description: z.string().optional().describe('Description of the event. Can contain HTML.'),
    location: z.string().optional().describe('Geographic location of the event as free-form text.'),
    allDay: z
      .boolean()
      .optional()
      .describe('Use whole dates with an exclusive end date for all-day events.'),
    timeZone: z
      .string()
      .optional()
      .describe(
        'Time zone of the event, as an IANA Time Zone Database name. Required for local times without an offset and for recurrence.',
      ),
    notificationLevel: NotificationLevel.or(z.literal('NOTIFICATION_LEVEL_UNSPECIFIED'))
      .optional()
      .describe(
        'Which email notification should be sent for this event update: NONE (also the default when unspecified, no notifications), EXTERNAL_ONLY (attendees outside Google Calendar only), or ALL (all attendees).',
      ),
    addGoogleMeetUrl: z
      .boolean()
      .optional()
      .describe('Whether to create a Google Meet URL for the event.'),
    visibility: z
      .enum(['default', 'public', 'private'])
      .optional()
      .describe('Visibility of the event: default, public, or private.'),
    eventLabelId: Event.shape.eventLabelId,
    eventLabelVersion: EventLabelVersion,
    colorId: z
      .string()
      .optional()
      .describe(
        'The color of the event: an ID (1 through 11) referring to an entry in the event section of the colors definition.',
      ),
    googleMeetUrl: z
      .string()
      .optional()
      .describe(
        'An existing full Google Meet URL to attach to the event. Wins over addGoogleMeetUrl when both are given.',
      ),
  }),
  output: Event,
};
