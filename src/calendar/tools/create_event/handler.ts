import type { calendar_v3 } from '@googleapis/calendar';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { buildEventDateTime } from '../../lib/datetime.js';
import { projectEvent } from '../../lib/event.js';
import { buildAttachments, buildAttendees, buildEventWriteFields } from '../../lib/event-write.js';
import { meetConferenceData } from '../../lib/meet.js';
import { toSendUpdates } from '../../lib/notifications.js';
import type { schema } from './schema.js';

type Input = z.infer<typeof schema.input>;

function workingLocation(location: Input['workingLocationProperties'] = {}) {
  const { type, customLocationLabel, officeLocation } = location;
  if (
    (type === 'CUSTOM_LOCATION') !== (customLocationLabel !== undefined) ||
    (type === 'OFFICE_LOCATION') !== (officeLocation !== undefined)
  ) {
    throw new Error('Working location details must match the selected location type.');
  }
  if (customLocationLabel !== undefined)
    return { type: 'customLocation', customLocation: { label: customLocationLabel } };
  if (officeLocation) return { type: 'officeLocation', officeLocation: forGoogle(officeLocation) };
  return { type: 'homeOffice', homeOffice: {} };
}

function eventProperties(args: Input): calendar_v3.Schema$Event {
  if (args.workingLocationProperties && args.eventType !== 'WORKING_LOCATION') {
    throw new Error('workingLocationProperties requires WORKING_LOCATION.');
  }
  switch (args.eventType) {
    case 'WORKING_LOCATION':
      return {
        eventType: 'workingLocation',
        visibility: 'public',
        transparency: 'transparent',
        workingLocationProperties: workingLocation(args.workingLocationProperties),
      };
    case 'FOCUS_TIME':
    case 'OUT_OF_OFFICE':
      if (args.allDay)
        throw new Error('Focus time and out of office must use timed start and end values.');
      return args.eventType === 'FOCUS_TIME'
        ? { eventType: 'focusTime', transparency: 'opaque', focusTimeProperties: {} }
        : { eventType: 'outOfOffice', transparency: 'opaque', outOfOfficeProperties: {} };
    case 'BIRTHDAY':
      return { eventType: 'birthday', visibility: 'private', transparency: 'transparent' };
    case 'DEFAULT':
    case 'EVENT_TYPE_UNSPECIFIED':
      return { eventType: 'default' };
    case undefined:
      return {};
  }
}

export async function handler(
  calendar: calendar_v3.Calendar,
  args: Input,
): Promise<z.infer<typeof schema.output>> {
  const conferenceData = meetConferenceData(args);
  const { data } = await calendar.events.insert(
    forGoogle({
      calendarId: args.calendarId ?? 'primary',
      sendUpdates: toSendUpdates(
        args.notificationLevel === 'NOTIFICATION_LEVEL_UNSPECIFIED'
          ? undefined
          : args.notificationLevel,
      ),
      supportsAttachments: args.attachments?.length ? true : undefined,
      eventLabelVersion: args.eventLabelVersion,
      conferenceDataVersion: conferenceData === undefined ? undefined : 1,
      requestBody: forGoogle({
        summary: args.summary,
        description: args.description,
        location: args.location,
        start: buildEventDateTime({
          dateTime: args.startTime,
          timeZone: args.timeZone,
          allDay: args.allDay,
        }),
        end: buildEventDateTime({
          dateTime: args.endTime,
          timeZone: args.timeZone,
          allDay: args.allDay,
        }),
        attendees: buildAttendees(args.attendees, args.attendeeEmails),
        attachments: buildAttachments(args.attachments),
        recurrence: args.recurrenceData,
        ...eventProperties(args),
        ...buildEventWriteFields(args),
        conferenceData,
        ...forGoogle({ visibility: args.visibility }),
        eventLabelId: args.eventLabelId,
        colorId: args.colorId,
      }),
    }),
  );
  return projectEvent(data);
}
