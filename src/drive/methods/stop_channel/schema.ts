import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    channelId: z
      .string()
      .min(1)
      .describe(
        'A UUID or similar unique string that identifies this channel: the id returned when the channel was opened.',
      ),
    resourceId: z
      .string()
      .min(1)
      .describe(
        'An opaque ID that identifies the resource being watched on this channel: the resourceId returned when the channel was opened.',
      ),
  }),
  /** Stop returns an empty body; we confirm which channel was stopped. */
  output: z.object({
    channelId: z.string().describe('The ID of the stopped channel.'),
    resourceId: z.string().describe('The resource ID of the stopped channel.'),
  }),
};
