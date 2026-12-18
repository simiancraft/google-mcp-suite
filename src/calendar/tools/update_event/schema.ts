import { z } from 'zod';
import { Event, EventLabelVersion } from '../../entities/Event.js';
import { AttachmentInput, AttendeeInput, eventWriteFields } from '../../entities/EventWrite.js';
import { NotificationLevel } from '../../entities/NotificationLevel.js';

export const schema = {
  input: z.strictObject({
    eventId: z.string().describe('The ID of the event to update.'),
    calendarId: z
      .string()
      .optional()
      .describe(
        "The calendar ID of the event to update. The default is the user's primary calendar.",
      ),
    summary: z.string().optional().describe('The new title of the event.'),
    description: z
      .string()
      .optional()
      .describe('The new description of the event. Can contain HTML.'),
    location: z.string().optional().describe('The new location of the event.'),
    startTime: z
      .string()
      .optional()
      .describe(
        'The new start time of the event, formatted as per ISO 8601. A start alone preserves duration.',
      ),
    endTime: z
      .string()
      .optional()
      .describe('The new end time of the event, formatted as per ISO 8601.'),
    allDay: z
      .boolean()
      .optional()
      .describe(
        'Supply both times when setting allDay. For whole days the end date is exclusive. Use timed bounds for focus time and out of office.',
      ),
    timeZone: z
      .string()
      .optional()
      .describe(
        'IANA time zone for the updated times. Supply it for local timestamps without an offset.',
      ),
    addedAttendees: z.array(AttendeeInput).optional().describe('Guests and resources to add.'),
    addedAttachments: z.array(AttachmentInput).optional().describe('Files to add by URL.'),
    removedAttachmentFileUrls: z
      .array(z.string())
      .optional()
      .describe('Exact URLs of attachments to remove.'),
    addedAttendeeEmails: z
      .array(z.string())
      .optional()
      .meta({ deprecated: true })
      .describe('Deprecated. Use addedAttendees. Only missing addresses are added.'),
    removedAttendeeEmails: z
      .array(z.string())
      .optional()
      .describe('Attendees to remove from the event, as email addresses.'),
    ...eventWriteFields,
    notificationLevel: NotificationLevel.or(z.literal('NOTIFICATION_LEVEL_UNSPECIFIED'))
      .optional()
      .describe(
        'Send email to NONE (also the default when unspecified), EXTERNAL_ONLY, or ALL attendees.',
      ),
    addGoogleMeetUrl: z
      .boolean()
      .optional()
      .describe('Whether to create or update a Google Meet URL for the event.'),
    googleMeetUrl: z
      .string()
      .optional()
      .describe(
        'An existing full Google Meet URL to attach to the event. Wins over addGoogleMeetUrl when both are given.',
      ),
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
  }),
  output: Event,
};
