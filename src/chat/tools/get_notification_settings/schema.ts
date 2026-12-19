import { z } from 'zod';
import { SpaceNotificationSetting } from '../../entities/SpaceNotificationSetting.js';

export const schema = {
  input: z.strictObject({
    conversationId: z
      .string()
      .optional()
      .describe('Conversation resource name spaces/{space}. Required here.'),
    threadId: z
      .string()
      .optional()
      .describe(
        "Thread resource name spaces/{space}/threads/{thread}, for that thread's follow state. Always refused here: this server cannot read thread follow state.",
      ),
  }),
  output: SpaceNotificationSetting,
};
