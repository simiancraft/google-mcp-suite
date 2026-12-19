import { z } from 'zod';
import { Attendee } from './Attendee.js';
import { EventConferenceData } from './EventConferenceData.js';
import { EventDateTime } from './EventDateTime.js';
import { Principal } from './Principal.js';
import { Reminder } from './Reminder.js';

export const Attachment = z.object({
  fileUrl: z.string().describe('URL of the attached file.'),
  title: z.string().optional().describe('Attachment title.'),
});

export const GuestPermissions = z.object({
  guestsCanInviteOthers: z.boolean().optional().describe('Guests can invite others.'),
  guestsCanModify: z.boolean().optional().describe('Guests can edit the event.'),
  guestsCanSeeGuests: z.boolean().optional().describe('Guests can see other guests.'),
});

export const WorkingLocationProperties = z.object({
  type: z
    .enum([
      'WORKING_LOCATION_TYPE_UNSPECIFIED',
      'HOME_OFFICE',
      'CUSTOM_LOCATION',
      'OFFICE_LOCATION',
    ])
    .optional()
    .describe('Kind of working location.'),
  customLocationLabel: z.string().optional().describe('Name of a custom location.'),
  officeLocation: z
    .object({
      buildingId: z.string().optional().describe('Building ID.'),
      floorId: z.string().optional().describe('Floor ID.'),
      floorSectionId: z.string().optional().describe('Floor section ID.'),
      deskId: z.string().optional().describe('Desk ID.'),
      label: z.string().optional().describe('Office name.'),
    })
    .optional()
    .describe('Office location details.'),
  timeZone: z.string().optional().describe('Working location IANA time zone.'),
});

export const Availability = z.enum([
  'AVAILABILITY_UNSPECIFIED',
  'AVAILABILITY_BUSY',
  'AVAILABILITY_FREE',
]);

const Label = z.object({
  id: z.string().describe('Calendar label ID.'),
  displayName: z.string().max(50).optional().describe('Label name.'),
  backgroundColor: z.string().optional().describe('Hex background color.'),
});

/**
 * An event on a calendar: a single appointment or a recurring series, with a
 * title, start and end times, attendees, and conference details.
 *
 * Fields here are the MCP-projected shape of the REST `events` resource:
 * `conferenceData` also supplies the `conferenceUrl` string, attendee `optional`
 * is renamed `optionalAttendee`, and `reminders.overrides` surfaces as
 * `overrideReminders`. Field docs use `.describe()` so they reach the wire JSON
 * Schema an MCP client reads.
 *
 * @see https://developers.google.com/workspace/calendar/api/concepts/events-calendars
 */
export const Event = z.object({
  id: z.string().describe('Opaque identifier of the event.'),
  status: z
    .string()
    .optional()
    .describe('Status of the event. One of: confirmed, tentative, cancelled.'),
  htmlLink: z
    .string()
    .optional()
    .describe('An absolute link to this event in the Google Calendar Web UI.'),
  created: z.string().optional().describe('Creation time of the event (as an RFC3339 timestamp).'),
  updated: z
    .string()
    .optional()
    .describe('Last modification time of the main event data (as an RFC3339 timestamp).'),
  summary: z.string().optional().describe('Title of the event.'),
  description: z.string().optional().describe('Description of the event. Can contain HTML.'),
  location: z.string().optional().describe('Geographic location of the event as free-form text.'),
  creator: Principal.optional().describe('The creator of the event.'),
  organizer: Principal.optional().describe('The organizer of the event.'),
  start: EventDateTime.optional().describe(
    'The (inclusive) start time of the event. For a recurring event, this is the start time of the first instance.',
  ),
  end: EventDateTime.optional().describe(
    'The (exclusive) end time of the event. For a recurring event, this is the end time of the first instance.',
  ),
  recurrence: z
    .array(z.string())
    .optional()
    .describe(
      'List of RRULE, EXRULE, RDATE, and EXDATE lines for a recurring event, as specified in RFC5545.',
    ),
  recurringEventId: z
    .string()
    .optional()
    .describe(
      'For an instance of a recurring event, the id of the recurring event to which this instance belongs.',
    ),
  originalStartTime: EventDateTime.optional().describe(
    'For an instance of a recurring event, the time at which this event would start according to the recurrence data.',
  ),
  transparency: z
    .string()
    .optional()
    .describe(
      'Whether the event blocks time on the calendar. One of: opaque (blocks time), transparent (does not block time).',
    ),
  visibility: z
    .string()
    .optional()
    .describe('Visibility of the event. One of: default, public, private, confidential.'),
  attendees: z.array(Attendee).optional().describe('The attendees of the event.'),
  eventType: z
    .string()
    .optional()
    .describe(
      'Specific type of the event. One of: birthday, default, focusTime, fromGmail, outOfOffice, workingLocation.',
    ),
  conferenceData: EventConferenceData.optional().describe('Conference joining details.'),
  attachments: z.array(Attachment).optional().describe('Files attached to the event.'),
  guestPermissions: GuestPermissions.optional().describe('Actions allowed for guests.'),
  workingLocationProperties: WorkingLocationProperties.optional().describe(
    'Working location details.',
  ),
  availability: Availability.optional().describe('Whether the event blocks time.'),
  label: Label.optional().describe('Label assigned to this event.'),
  taskId: z.string().optional().describe('Google Task linked to this focus time block.'),
  useDefaultReminders: z.boolean().optional().describe('Use the calendar default reminders.'),
  conferenceUrl: z.string().optional().describe('The Google Meet link for the event.'),
  eventLabelId: z
    .string()
    .optional()
    .describe(
      'ID of a label in labelProperties.eventLabels on this calendar. Set eventLabelVersion to 1 when writing this field.',
    ),
  colorId: z
    .string()
    .optional()
    .describe(
      'The color of the event: an ID referring to an entry in the event section of the colors definition.',
    ),
  overrideReminders: z
    .array(Reminder)
    .optional()
    .describe('Event-specific reminders, overriding the calendar defaults.'),
});

export const EventLabelVersion = z
  .number()
  .int()
  .min(0)
  .max(1)
  .optional()
  .describe('Set 1 to use eventLabelId and ignore colorId. Version 0 (default) uses colorId.');

export type Event = z.infer<typeof Event>;
