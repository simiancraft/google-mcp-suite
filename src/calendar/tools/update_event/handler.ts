import type { calendar_v3 } from '@googleapis/calendar';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { applyAttendeeDeltas } from '../../lib/attendees.js';
import { projectEvent } from '../../lib/event.js';
import { applyEventDeltas } from '../../lib/event-deltas.js';
import { patchTimes } from '../../lib/event-times.js';
import { buildAttachments, buildAttendees, buildEventWriteFields } from '../../lib/event-write.js';
import { meetConferenceData } from '../../lib/meet.js';
import { toSendUpdates } from '../../lib/notifications.js';
import type { schema } from './schema.js';

export async function handler(
  calendar: calendar_v3.Calendar,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const calendarId = args.calendarId ?? 'primary';
  const fields = buildEventWriteFields(args);
  const guests =
    args.addedAttendees?.length ||
    args.addedAttendeeEmails?.length ||
    args.removedAttendeeEmails?.length;
  const files = args.addedAttachments?.length || args.removedAttachmentFileUrls?.length;
  const moveStart = args.startTime !== undefined && args.endTime === undefined;
  const zoneOnly =
    args.timeZone !== undefined && args.startTime === undefined && args.endTime === undefined;
  const current =
    guests || files || moveStart || zoneOnly
      ? (await calendar.events.get({ calendarId, eventId: args.eventId })).data
      : undefined;
  if (guests && current?.attendeesOmitted) {
    throw new Error('Cannot replace an incomplete attendee list.');
  }
  const conferenceData = meetConferenceData(args);
  const { data } = await calendar.events.patch(
    forGoogle({
      calendarId,
      eventId: args.eventId,
      sendUpdates: toSendUpdates(
        args.notificationLevel === 'NOTIFICATION_LEVEL_UNSPECIFIED'
          ? undefined
          : args.notificationLevel,
      ),
      eventLabelVersion: args.eventLabelVersion,
      conferenceDataVersion: conferenceData === undefined ? undefined : 1,
      supportsAttachments: files ? true : undefined,
      requestBody: forGoogle({
        summary: args.summary,
        description: args.description,
        location: args.location,
        ...patchTimes(args, current),
        attendees: guests
          ? applyAttendeeDeltas(current?.attendees ?? [], {
              added: buildAttendees(args.addedAttendees, args.addedAttendeeEmails),
              removed: args.removedAttendeeEmails,
            })
          : undefined,
        attachments: files
          ? applyEventDeltas<calendar_v3.Schema$EventAttachment>(
              current?.attachments ?? [],
              buildAttachments(args.addedAttachments),
              args.removedAttachmentFileUrls,
              (file) => file.fileUrl,
            )
          : undefined,
        ...fields,
        conferenceData,
        visibility: args.visibility,
        eventLabelId: args.eventLabelId,
        colorId: args.colorId,
      }),
    }),
  );
  return projectEvent(data);
}
