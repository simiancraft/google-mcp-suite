import type { calendar_v3 } from '@googleapis/calendar';
import { narrow } from '../../lib/utils/narrow.js';
import type { Attendee } from '../entities/Attendee.js';
import type { Event } from '../entities/Event.js';
import type { Principal } from '../entities/Principal.js';
import { Reminder } from '../entities/Reminder.js';
import { projectConference } from './conference.js';
import { projectEventDateTime } from './datetime.js';

/** The REST shape of an event's creator and organizer (structurally identical). */
type RestPrincipal = NonNullable<calendar_v3.Schema$Event['creator']>;

/** Project a REST event principal (creator or organizer) onto the Principal shape. */
function projectPrincipal(principal: RestPrincipal): Principal {
  return {
    email: principal.email,
    displayName: principal.displayName,
    self: principal.self,
  };
}

/** Project a REST attendee onto the Attendee shape (`optional` -> `optionalAttendee`). */
function projectAttendee(attendee: calendar_v3.Schema$EventAttendee): Attendee {
  return {
    id: attendee.id ?? undefined,
    email: attendee.email ?? '',
    displayName: attendee.displayName ?? undefined,
    organizer: attendee.organizer ?? undefined,
    self: attendee.self ?? undefined,
    resource: attendee.resource ?? undefined,
    optionalAttendee: attendee.optional ?? undefined,
    responseStatus: attendee.responseStatus ?? undefined,
    comment: attendee.comment ?? undefined,
    additionalGuests: attendee.additionalGuests ?? undefined,
  };
}

/** Project a REST reminder onto the Reminder shape; unknown delivery methods drop rather than masquerade as popups. */
export function projectReminder(reminder: calendar_v3.Schema$EventReminder): Reminder {
  return {
    method: narrow(reminder.method, Reminder.shape.method.unwrap().options),
    minutes: reminder.minutes ?? 0,
  };
}

function workingLocation(
  location: calendar_v3.Schema$EventWorkingLocationProperties,
): Event['workingLocationProperties'] {
  const type = location.type;
  return {
    type:
      type === 'homeOffice'
        ? 'HOME_OFFICE'
        : type === 'customLocation'
          ? 'CUSTOM_LOCATION'
          : type === 'officeLocation'
            ? 'OFFICE_LOCATION'
            : undefined,
    officeLocation: location.officeLocation ?? undefined,
    customLocationLabel: location.customLocation?.label,
  };
}

/** Project a REST event onto the shared MCP shape, retaining legacy fields. */
export function projectEvent(data: calendar_v3.Schema$Event): Event {
  const conferenceData = projectConference(data);
  const { guestsCanInviteOthers, guestsCanModify, guestsCanSeeOtherGuests } = data;
  return {
    id: data.id ?? '',
    status: data.status ?? undefined,
    htmlLink: data.htmlLink ?? undefined,
    created: data.created ?? undefined,
    updated: data.updated ?? undefined,
    summary: data.summary ?? undefined,
    description: data.description ?? undefined,
    location: data.location ?? undefined,
    creator: data.creator ? projectPrincipal(data.creator) : undefined,
    organizer: data.organizer ? projectPrincipal(data.organizer) : undefined,
    start: data.start ? projectEventDateTime(data.start) : undefined,
    end: data.end ? projectEventDateTime(data.end) : undefined,
    recurrence: data.recurrence ?? undefined,
    recurringEventId: data.recurringEventId ?? undefined,
    originalStartTime: data.originalStartTime
      ? projectEventDateTime(data.originalStartTime)
      : undefined,
    transparency: data.transparency ?? undefined,
    visibility: data.visibility ?? undefined,
    attendees: data.attendees ? data.attendees.map(projectAttendee) : undefined,
    eventType: data.eventType ?? undefined,
    conferenceData,
    conferenceUrl: conferenceData?.videoEntryPoint?.uri,
    attachments: data.attachments?.flatMap((file) =>
      file.fileUrl == null ? [] : [{ fileUrl: file.fileUrl, title: file.title ?? undefined }],
    ),
    guestPermissions:
      guestsCanInviteOthers == null && guestsCanModify == null && guestsCanSeeOtherGuests == null
        ? undefined
        : {
            guestsCanInviteOthers: guestsCanInviteOthers ?? undefined,
            guestsCanModify: guestsCanModify ?? undefined,
            guestsCanSeeGuests: guestsCanSeeOtherGuests ?? undefined,
          },
    workingLocationProperties: data.workingLocationProperties
      ? workingLocation(data.workingLocationProperties)
      : undefined,
    availability:
      data.transparency === 'opaque'
        ? 'AVAILABILITY_BUSY'
        : data.transparency === 'transparent'
          ? 'AVAILABILITY_FREE'
          : undefined,
    label: data.eventLabelId == null ? undefined : { id: data.eventLabelId },
    useDefaultReminders: data.reminders?.useDefault ?? undefined,
    eventLabelId: data.eventLabelId ?? undefined,
    colorId: data.colorId ?? undefined,
    overrideReminders: data.reminders?.overrides
      ? data.reminders.overrides.map(projectReminder)
      : undefined,
  };
}
