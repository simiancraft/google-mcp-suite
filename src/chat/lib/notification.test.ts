import { describe, expect, it } from 'bun:test';
import {
  MuteSetting,
  NotificationSetting,
  SpaceNotificationSetting,
} from '../entities/SpaceNotificationSetting.js';
import {
  projectSpaceNotificationSetting,
  refuseThreadMode,
  spaceNotificationSettingName,
  spaceNotificationUpdate,
} from './notification.js';

describe('projectSpaceNotificationSetting', () => {
  it('projects every frequency with every mute state and nothing else', () => {
    for (const notificationSetting of NotificationSetting.options) {
      for (const muteSetting of MuteSetting.options) {
        const result = projectSpaceNotificationSetting({
          name: 'users/me/spaces/ABC/spaceNotificationSetting',
          notificationSetting,
          muteSetting,
        });
        expect(SpaceNotificationSetting.parse(result)).toStrictEqual({
          notificationSetting,
          muteSetting,
        });
      }
    }
  });

  it('keeps the one setting a partial response carries', () => {
    expect(
      JSON.parse(JSON.stringify(projectSpaceNotificationSetting({ notificationSetting: 'OFF' }))),
    ).toStrictEqual({ notificationSetting: 'OFF' });
    expect(
      JSON.parse(JSON.stringify(projectSpaceNotificationSetting({ muteSetting: 'MUTED' }))),
    ).toStrictEqual({ muteSetting: 'MUTED' });
  });

  it('drops missing, unspecified, and unknown values instead of guessing', () => {
    for (const setting of [
      {},
      { notificationSetting: null, muteSetting: null },
      {
        notificationSetting: 'NOTIFICATION_SETTING_UNSPECIFIED',
        muteSetting: 'MUTE_SETTING_UNSPECIFIED',
      },
      { notificationSetting: 'SOMETIMES', muteSetting: 'SNOOZED' },
    ]) {
      const result = projectSpaceNotificationSetting(setting);
      expect(JSON.parse(JSON.stringify(SpaceNotificationSetting.parse(result)))).toStrictEqual({});
    }
  });

  it('never carries a thread field, even when the response is given one', () => {
    const withThreadFields = {
      muteSetting: 'UNMUTED',
      followState: 'FOLLOWED',
      threadId: 'spaces/ABC/threads/T1',
    };
    const result = projectSpaceNotificationSetting(withThreadFields);
    expect(Object.keys(result).sort()).toEqual(['muteSetting', 'notificationSetting']);
  });
});

describe('spaceNotificationSettingName', () => {
  it("names the calling user's own setting for the conversation", () => {
    expect(spaceNotificationSettingName('spaces/ABC')).toBe(
      'users/me/spaces/ABC/spaceNotificationSetting',
    );
  });

  it('refuses a missing or malformed conversation', () => {
    expect(() => spaceNotificationSettingName(undefined)).toThrow('conversationId is required');
    for (const conversationId of ['', 'ABC', 'spaces/ABC/threads/T1', 'users/me/spaces/ABC']) {
      expect(() => spaceNotificationSettingName(conversationId)).toThrow(
        'conversationId must be a conversation resource name',
      );
    }
  });
});

describe('refuseThreadMode', () => {
  it('passes when no thread input is supplied', () => {
    expect(() => refuseThreadMode({})).not.toThrow();
    expect(() => refuseThreadMode({ threadId: undefined, followState: undefined })).not.toThrow();
  });

  it('refuses any thread input, alone or together', () => {
    for (const thread of [
      { threadId: 'spaces/ABC/threads/T1' },
      { threadId: '' },
      { followState: 'FOLLOWED' },
      { threadId: 'spaces/ABC/threads/T1', followState: 'NOT_FOLLOWED' },
    ]) {
      expect(() => refuseThreadMode(thread)).toThrow('Thread follow state is not supported');
    }
  });
});

describe('spaceNotificationUpdate', () => {
  it('masks and sends only the frequency', () => {
    for (const notificationSetting of NotificationSetting.options) {
      expect(spaceNotificationUpdate({ notificationSetting })).toStrictEqual({
        updateMask: 'notification_setting',
        requestBody: { notificationSetting },
      });
    }
  });

  it('masks and sends only the mute state', () => {
    for (const muteSetting of MuteSetting.options) {
      expect(
        spaceNotificationUpdate({ muteSetting, notificationSetting: undefined }),
      ).toStrictEqual({ updateMask: 'mute_setting', requestBody: { muteSetting } });
    }
  });

  it('masks and sends both settings together', () => {
    expect(
      spaceNotificationUpdate({ notificationSetting: 'FOR_YOU', muteSetting: 'UNMUTED' }),
    ).toStrictEqual({
      updateMask: 'notification_setting,mute_setting',
      requestBody: { notificationSetting: 'FOR_YOU', muteSetting: 'UNMUTED' },
    });
  });

  it('refuses an update that sets nothing', () => {
    for (const settings of [{}, { notificationSetting: undefined, muteSetting: undefined }]) {
      expect(() => spaceNotificationUpdate(settings)).toThrow(
        'Provide at least one of notificationSetting or muteSetting.',
      );
    }
  });
});
