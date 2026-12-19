import { forGoogle, type Optional } from '../../lib/optionality.js';
import type { AttachmentInput, AttendeeInput, EventWriteFields } from '../entities/EventWrite.js';
import { applyAttendeeDeltas } from './attendees.js';

export function buildAttendees(attendees: Optional<AttendeeInput[]>, emails: Optional<string[]>) {
  if (!attendees && !emails) return undefined;
  const structured = (attendees ?? []).map(({ optionalAttendee, ...fields }) =>
    forGoogle({ ...fields, optional: optionalAttendee }),
  );
  return applyAttendeeDeltas(structured, { added: emails });
}

export function buildAttachments(attachments: Optional<AttachmentInput[]>) {
  return attachments?.map((attachment) => forGoogle(attachment));
}

export function buildEventWriteFields({
  guestPermissions,
  availability,
  useDefaultReminders,
  overrideReminders,
}: EventWriteFields) {
  if (useDefaultReminders && overrideReminders) {
    throw new Error('useDefaultReminders cannot be true with overrideReminders.');
  }
  return forGoogle({
    guestsCanInviteOthers: guestPermissions?.guestsCanInviteOthers,
    guestsCanModify: guestPermissions?.guestsCanModify,
    guestsCanSeeOtherGuests: guestPermissions?.guestsCanSeeGuests,
    transparency:
      availability === undefined
        ? undefined
        : availability === 'AVAILABILITY_FREE'
          ? 'transparent'
          : 'opaque',
    reminders: overrideReminders
      ? { useDefault: false, overrides: overrideReminders }
      : useDefaultReminders === undefined
        ? undefined
        : { useDefault: useDefaultReminders },
  });
}

/**
 * The write fields for `events.patch`. A patch merges `reminders` into the
 * stored object, so `useDefault` sent alone leaves the event's overrides in
 * place: Google refuses that with `useDefault: true` and keeps the overrides
 * with `useDefault: false`. An empty `overrides` clears them.
 */
export function patchEventWriteFields(args: EventWriteFields) {
  const fields = buildEventWriteFields(args);
  return fields.reminders
    ? { ...fields, reminders: { overrides: [], ...fields.reminders } }
    : fields;
}
