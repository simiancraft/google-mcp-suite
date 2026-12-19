import { z } from 'zod';
import {
  FollowState,
  MuteSetting,
  NotificationSetting,
  SpaceNotificationSetting,
} from '../../entities/SpaceNotificationSetting.js';

export const schema = {
  input: z.strictObject({
    conversationId: z
      .string()
      .optional()
      .describe('Conversation resource name spaces/{space}. Required here.'),
    notificationSetting: NotificationSetting.optional().describe(
      'Notification frequency preference for the space. ALL notifies for all messages, MAIN_CONVERSATIONS for main conversations only, FOR_YOU for mentions, @all, and followed threads, and OFF for none. Google rejects FOR_YOU in a 1:1 direct message, and its REST reference marks MAIN_CONVERSATIONS unavailable there too. Omit to leave the frequency unchanged.',
    ),
    muteSetting: MuteSetting.optional().describe(
      'Mute status for the space. MUTED suppresses all notifications regardless of notificationSetting; UNMUTED delivers them according to notificationSetting. Omit to leave the mute state unchanged.',
    ),
    threadId: z
      .string()
      .optional()
      .describe(
        'Thread resource name spaces/{space}/threads/{thread} whose follow state to set. Always refused here: this server cannot change thread follow state.',
      ),
    followState: FollowState.optional().describe(
      'Follow state to set for the thread named by threadId. Always refused here, with threadId.',
    ),
  }),
  output: SpaceNotificationSetting,
};
