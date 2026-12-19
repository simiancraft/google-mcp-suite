import { z } from 'zod';
import { Channel, ChannelInput } from '../../entities/Channel.js';

export const schema = {
  input: z.strictObject({
    ...ChannelInput.shape,
    calendarId: z
      .string()
      .optional()
      .describe("The calendar ID to watch. The default is the user's primary calendar."),
    eventTypes: z
      .array(
        z.enum(['birthday', 'default', 'focusTime', 'fromGmail', 'outOfOffice', 'workingLocation']),
      )
      .optional()
      .describe('Event types of resources to watch. If unset, all event types are watched.'),
  }),
  output: Channel,
};
