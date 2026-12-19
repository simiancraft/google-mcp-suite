import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { update_label } from './index.js';

const { handler, schema } = update_label;
const labelId = 'Label_42';

function stub(data: gmail_v1.Schema$Label) {
  const patch = mock(async (_params: gmail_v1.Params$Resource$Users$Labels$Patch) => ({ data }));
  const gmail = { users: { labels: { patch } } } as unknown as gmail_v1.Gmail;
  return { gmail, patch };
}

it('transcribes update_label and rejects legacy name and invalid enum inputs', () => {
  expect(update_label.source).toBe(
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/update_label',
  );
  expect(update_label.annotations).toEqual({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  });
  expect(Object.keys(schema.input.shape)).toEqual([
    'labelId',
    'displayName',
    'color',
    'colorPreset',
    'messageListVisibility',
    'labelListVisibility',
  ]);
  expect(schema.input.shape.colorPreset.unwrap().options).toHaveLength(21);
  expect(schema.input.parse({ labelId })).toStrictEqual({ labelId });
  expect(schema.input.safeParse({ displayName: 'Work' }).success).toBe(false);
  for (const field of [
    { name: 'Work' },
    { colorPreset: 'LABEL_COLOR_PRESET_UNSPECIFIED' },
    { colorPreset: 'RED' },
    { messageListVisibility: 'show' },
    { labelListVisibility: 'labelHide' },
  ])
    expect(schema.input.safeParse({ labelId, ...field }).success).toBe(false);
});

it('patches display settings and projects the returned label and counts', async () => {
  const color = { backgroundColor: '#fad165', textColor: '#000000' };
  const counts = { threadsTotal: 3, threadsUnread: 0, messagesTotal: 7, messagesUnread: 0 };
  const requestBody = {
    name: 'Work',
    color,
    messageListVisibility: 'hide',
    labelListVisibility: 'labelShowIfUnread',
  };
  const { gmail, patch } = stub({ id: labelId, type: 'user', ...requestBody, ...counts });
  const settings = {
    colorPreset: 'LABEL_COLOR_PRESET_YELLOW',
    messageListVisibility: 'HIDE',
    labelListVisibility: 'LABEL_SHOW_IF_UNREAD',
  } as const;
  const result = await handler(
    gmail,
    schema.input.parse({ labelId, displayName: 'Work', ...settings }),
  );
  expect(patch.mock.calls).toStrictEqual([[{ userId: 'me', id: labelId, requestBody }]]);
  expect(schema.output.parse(result)).toStrictEqual({
    labelId,
    name: 'Work',
    color,
    labelType: 'USER',
    ...counts,
    ...settings,
  });
});

it('patches only visibility and recognizes the existing color from Gmail', async () => {
  const color = { backgroundColor: '#4A86E8', textColor: '#FFFFFF' };
  const { gmail, patch } = stub({
    id: labelId,
    name: 'Work',
    color,
    messageListVisibility: 'show',
    labelListVisibility: 'labelHide',
  });
  const result = await handler(gmail, { labelId, labelListVisibility: 'LABEL_HIDE' });
  expect(patch.mock.calls).toStrictEqual([
    [{ userId: 'me', id: labelId, requestBody: { labelListVisibility: 'labelHide' } }],
  ]);
  expect(schema.output.parse(result)).toEqual({
    labelId,
    name: 'Work',
    color,
    colorPreset: 'LABEL_COLOR_PRESET_BLUE',
    messageListVisibility: 'SHOW',
    labelListVisibility: 'LABEL_HIDE',
  });
});

it('preserves deprecated custom colors and drops unknown REST enum values', async () => {
  const color = { backgroundColor: '#000000', textColor: '#cccccc' };
  const { gmail, patch } = stub({
    id: labelId,
    name: 'Work',
    color,
    type: 'other',
    messageListVisibility: 'other',
    labelListVisibility: 'other',
  });
  const result = await handler(gmail, schema.input.parse({ labelId, color }));
  expect(patch.mock.calls).toStrictEqual([[{ userId: 'me', id: labelId, requestBody: { color } }]]);
  expect(schema.output.parse(result)).toEqual({
    labelId,
    name: 'Work',
    color,
    colorPreset: 'LABEL_COLOR_PRESET_UNSPECIFIED',
  });
});
