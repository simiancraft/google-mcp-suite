import type { calendar_v3 } from '@googleapis/calendar';
import { forGoogle, type Optional } from '../../lib/optionality.js';
import { applyEventDeltas } from './event-deltas.js';

/** Remove guests first, then add missing addresses case-insensitively. */
export function applyAttendeeDeltas(
  attendees: calendar_v3.Schema$EventAttendee[],
  deltas: {
    added?: Optional<(string | calendar_v3.Schema$EventAttendee)[]>;
    removed?: Optional<string[]>;
  },
): calendar_v3.Schema$EventAttendee[] {
  return applyEventDeltas(
    attendees,
    deltas.added?.map((entry) => (typeof entry === 'string' ? { email: entry } : entry)),
    deltas.removed?.map((email) => email.toLowerCase()),
    (attendee) => attendee.email?.toLowerCase(),
  );
}

/**
 * Rewrite the self attendee's invitation response in a REST attendee array:
 * set its `responseStatus` and, when a comment is given, its `comment`,
 * leaving every other attendee untouched. Throws when no attendee carries
 * `self: true`: the authenticated user is not on the guest list, so there is
 * no response of theirs to rewrite.
 */
export function respondAsSelf(
  attendees: calendar_v3.Schema$EventAttendee[],
  response: {
    responseStatus: 'declined' | 'tentative' | 'accepted';
    comment?: Optional<string>;
  },
): calendar_v3.Schema$EventAttendee[] {
  const self = attendees.find((attendee) => attendee.self === true);
  if (self === undefined) {
    throw new Error(
      'The event has no self attendee; the authenticated user is not on the guest list, so there is no response to set.',
    );
  }
  return attendees.map((attendee) =>
    attendee === self
      ? {
          ...attendee,
          responseStatus: response.responseStatus,
          ...forGoogle({ comment: response.comment }),
        }
      : attendee,
  );
}
