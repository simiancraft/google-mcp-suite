import { z } from 'zod';
import { Attendee } from './Attendee.js';
import { Attachment, Availability, GuestPermissions } from './Event.js';
import { Reminder } from './Reminder.js';

export const AttendeeInput = Attendee.omit({ id: true, organizer: true, self: true, comment: true })
  .extend({
    responseStatus: z
      .enum(['needsAction', 'declined', 'tentative', 'accepted'])
      .optional()
      .describe('Invitation response. Prefer needsAction for new attendees.'),
  })
  .strict();

export const AttachmentInput = Attachment.strict();

export const eventWriteFields = {
  guestPermissions: GuestPermissions.strict()
    .optional()
    .describe('Actions guests may take on this event.'),
  availability: Availability.optional().describe(
    'AVAILABILITY_FREE leaves time free. AVAILABILITY_BUSY and AVAILABILITY_UNSPECIFIED block time.',
  ),
  overrideReminders: z
    .array(Reminder.required())
    .optional()
    .describe('Event reminders replacing calendar defaults. An empty list disables reminders.'),
  useDefaultReminders: z
    .boolean()
    .optional()
    .describe(
      'Use calendar defaults. Cannot be true with overrideReminders. False alone disables reminders.',
    ),
};

export type AttendeeInput = z.infer<typeof AttendeeInput>;
export type AttachmentInput = z.infer<typeof AttachmentInput>;
export type EventWriteFields = z.infer<z.ZodObject<typeof eventWriteFields>>;
