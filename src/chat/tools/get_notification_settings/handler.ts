import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import {
  projectSpaceNotificationSetting,
  refuseThreadMode,
  spaceNotificationSettingName,
} from '../../lib/notification.js';
import type { schema } from './schema.js';

export async function handler(
  chat: chat_v1.Chat,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { conversationId, threadId } = args;
  refuseThreadMode({ threadId });
  const { data } = await chat.users.spaces.spaceNotificationSetting.get({
    name: spaceNotificationSettingName(conversationId),
  });
  return projectSpaceNotificationSetting(data);
}
