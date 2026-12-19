import { z } from 'zod';
import { Channel, ChannelInput } from '../../entities/Channel.js';

/**
 * The reference page documents `calendarId` as the method's only parameter.
 * The discovery document also carries the `acl.list` paging and sync
 * parameters on this method; they are not on the page, so they are not
 * inputs here.
 */
export const schema = {
  input: z.strictObject({
    ...ChannelInput.shape,
    calendarId: z
      .string()
      .optional()
      .describe(
        "The calendar ID whose access control rules to watch. The default is the user's primary calendar.",
      ),
  }),
  output: Channel,
};
