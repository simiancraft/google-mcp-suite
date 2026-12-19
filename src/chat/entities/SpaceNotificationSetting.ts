import { z } from 'zod';

/** How often a Chat conversation notifies the calling user. */
export const NotificationSetting = z.enum(['ALL', 'MAIN_CONVERSATIONS', 'FOR_YOU', 'OFF']);

/** Whether a Chat conversation is muted for the calling user. */
export const MuteSetting = z.enum(['UNMUTED', 'MUTED']);

/** Whether the calling user follows a Chat thread. */
export const FollowState = z.enum(['FOLLOWED', 'NOT_FOLLOWED']);

/**
 * The calling user's notification settings for one Chat conversation: the
 * notification frequency and the mute state.
 *
 * @see https://developers.google.com/workspace/chat/api/reference/rest/v1/users.spaces.spaceNotificationSetting
 */
export const SpaceNotificationSetting = z.object({
  notificationSetting: NotificationSetting.optional().describe(
    'Notification frequency preference for the space. ALL notifies for all messages, MAIN_CONVERSATIONS for main conversations only, FOR_YOU for @mentions, @all, and followed threads, and OFF for none.',
  ),
  muteSetting: MuteSetting.optional().describe(
    'Whether the space is muted. MUTED suppresses all notifications regardless of notificationSetting; UNMUTED delivers them according to notificationSetting.',
  ),
  followState: FollowState.optional().describe(
    'Follow state of a requested thread. Never returned here: this server cannot read or change thread follow state.',
  ),
  threadId: z
    .string()
    .optional()
    .describe(
      'Resource name spaces/{space}/threads/{thread} of the thread whose follow state was read or updated. Never returned here: this server cannot read or change thread follow state.',
    ),
});
