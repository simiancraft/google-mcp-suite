import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { forGoogle } from '../../lib/optionality.js';
import { narrow } from '../../lib/utils/narrow.js';
import {
  type MuteSetting,
  type NotificationSetting,
  SpaceNotificationSetting,
} from '../entities/SpaceNotificationSetting.js';
import { spaceName } from './membership.js';

/** The space settings alone; REST carries no thread follow state, so followState and threadId stay absent. */
export function projectSpaceNotificationSetting(
  setting: chat_v1.Schema$SpaceNotificationSetting,
): z.infer<typeof SpaceNotificationSetting> {
  return {
    notificationSetting: narrow(
      setting.notificationSetting,
      SpaceNotificationSetting.shape.notificationSetting.unwrap().options,
    ),
    muteSetting: narrow(
      setting.muteSetting,
      SpaceNotificationSetting.shape.muteSetting.unwrap().options,
    ),
  };
}

/** users/me/spaces/{space}/spaceNotificationSetting: the calling user's own settings for the conversation. */
export function spaceNotificationSettingName(conversationId: string | undefined): string {
  if (conversationId === undefined) {
    throw new Error('conversationId is required: the conversation resource name, spaces/{space}.');
  }
  return `users/me/${spaceName(conversationId)}/spaceNotificationSetting`;
}

/**
 * Refuses the hosted tools' thread mode. The Chat REST API has no thread follow
 * state for a user to read or write, and the conversation's own settings are a
 * different thing, so they never stand in for it.
 */
export function refuseThreadMode(thread: {
  threadId?: string | undefined;
  followState?: string | undefined;
}): void {
  if (thread.threadId === undefined && thread.followState === undefined) return;
  throw new Error(
    "Thread follow state is not supported: the Chat REST API gives this server no way to read or change whether the account follows a thread, and the conversation's own notification settings are not a substitute. Nothing was read or changed; omit threadId and followState.",
  );
}

/** The mask and body for a settings patch: exactly the supplied settings, so an omitted one keeps its value. */
export function spaceNotificationUpdate(settings: {
  notificationSetting?: z.infer<typeof NotificationSetting> | undefined;
  muteSetting?: z.infer<typeof MuteSetting> | undefined;
}): { updateMask: string; requestBody: chat_v1.Schema$SpaceNotificationSetting } {
  const { notificationSetting, muteSetting } = settings;
  const paths = [
    notificationSetting === undefined ? undefined : 'notification_setting',
    muteSetting === undefined ? undefined : 'mute_setting',
  ].filter((path) => path !== undefined);
  if (paths.length === 0) {
    throw new Error('Provide at least one of notificationSetting or muteSetting.');
  }
  return {
    updateMask: paths.join(','),
    requestBody: forGoogle({ notificationSetting, muteSetting }),
  };
}
