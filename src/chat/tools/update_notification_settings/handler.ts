import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import {
  projectSpaceNotificationSetting,
  refuseThreadMode,
  spaceNotificationSettingName,
  spaceNotificationUpdate,
} from '../../lib/notification.js';
import type { schema } from './schema.js';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { conversationId, notificationSetting, muteSetting, threadId, followState } = args;
  const inThreadMode = threadId !== undefined || followState !== undefined;
  if (inThreadMode && (notificationSetting !== undefined || muteSetting !== undefined)) {
    throw new Error(
      'Set notificationSetting and muteSetting for a conversation, or threadId and followState for a thread, never both. Nothing was changed.',
    );
  }
  refuseThreadMode({ threadId, followState });
  const name = spaceNotificationSettingName(conversationId);
  const { data } = await chat.users.spaces.spaceNotificationSetting.patch({
    name,
    ...spaceNotificationUpdate({ notificationSetting, muteSetting }),
  });
  return projectSpaceNotificationSetting(data);
}
