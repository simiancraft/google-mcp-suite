import { describe, expect, it } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

async function create(input: unknown, expected: gmail_v1.Schema$Label) {
  const gmail = {
    users: {
      labels: {
        create: async (params: gmail_v1.Params$Resource$Users$Labels$Create) => {
          expect(params).toStrictEqual({ userId: 'me', requestBody: expected });
          return { data: { id: 'Label_42', type: 'user', ...params.requestBody } };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
  return schema.output.parse(await handler(gmail, schema.input.parse(input)));
}

describe('create_label', () => {
  it('maps a preset and visibility settings in both directions', async () => {
    const settings = {
      colorPreset: 'LABEL_COLOR_PRESET_BLUE',
      messageListVisibility: 'HIDE',
      labelListVisibility: 'LABEL_SHOW_IF_UNREAD',
    };
    const color = { backgroundColor: '#4a86e8', textColor: '#ffffff' };
    const result = await create(
      { displayName: 'Work', ...settings },
      {
        name: 'Work',
        color,
        messageListVisibility: 'hide',
        labelListVisibility: 'labelShowIfUnread',
      },
    );
    expect(result).toMatchObject({
      labelId: 'Label_42',
      name: 'Work',
      labelType: 'USER',
      color,
      ...settings,
    });
  });

  it('prefers a specific preset over legacy colors and defaults unspecified label visibility', async () => {
    await create(
      {
        displayName: 'Work',
        color: { backgroundColor: '#ffffff', textColor: '#000000' },
        colorPreset: 'LABEL_COLOR_PRESET_RED',
        labelListVisibility: 'LABEL_LIST_VISIBILITY_UNSPECIFIED',
      },
      {
        name: 'Work',
        color: { backgroundColor: '#fb4c2f', textColor: '#ffffff' },
        messageListVisibility: 'show',
        labelListVisibility: 'labelShow',
      },
    );
  });

  it('uses visible defaults and leaves the color unset by default', async () => {
    const result = await create(
      { displayName: 'Work' },
      { name: 'Work', messageListVisibility: 'show', labelListVisibility: 'labelShow' },
    );
    expect(result).toMatchObject({
      messageListVisibility: 'SHOW',
      labelListVisibility: 'LABEL_SHOW',
    });
    expect(result.colorPreset).toBeUndefined();
  });

  it('preserves a custom pair with unspecified preset and visibility', async () => {
    const color = { backgroundColor: '#4a86e8', textColor: '#000000' };
    const result = await create(
      {
        displayName: 'Work',
        color,
        colorPreset: 'LABEL_COLOR_PRESET_UNSPECIFIED',
        messageListVisibility: 'MESSAGE_LIST_VISIBILITY_UNSPECIFIED',
        labelListVisibility: 'LABEL_HIDE',
      },
      { name: 'Work', color, messageListVisibility: 'show', labelListVisibility: 'labelHide' },
    );
    expect(result.colorPreset).toBe('LABEL_COLOR_PRESET_UNSPECIFIED');
    expect(result.labelListVisibility).toBe('LABEL_HIDE');
  });

  it('rejects unknown tiles and REST visibility spellings', () => {
    for (const field of [
      { colorPreset: 'BLUE' },
      { messageListVisibility: 'show' },
      { labelListVisibility: 'labelShow' },
    ]) {
      expect(schema.input.safeParse({ displayName: 'Work', ...field }).success).toBe(false);
    }
  });
});
