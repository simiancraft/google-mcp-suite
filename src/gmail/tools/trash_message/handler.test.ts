import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { trash_message } from './index.js';

const { handler, schema } = trash_message;

it('transcribes the trash_message contract', () => {
  expect(trash_message.source).toBe(
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/trash_message',
  );
  expect(trash_message.annotations).toEqual({
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  });
  expect(Object.keys(schema.input.shape)).toEqual(['messageId']);
  expect(schema.input.safeParse({}).success).toBe(false);
  expect(schema.input.safeParse({ messageId: 1 }).success).toBe(false);
  expect(schema.input.safeParse({ messageId: 'M1', userId: 'other' }).success).toBe(false);
  expect(Object.keys(schema.output.shape)).toEqual([]);
});

it('calls messages.trash and returns an empty response', async () => {
  const trash = mock(async (_params: { userId: string; id: string }) => ({
    data: { id: 'M1', labelIds: ['TRASH'] },
  }));
  const gmail = { users: { messages: { trash } } } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse({ messageId: 'M1' }));
  expect(trash.mock.calls).toEqual([[{ userId: 'me', id: 'M1' }]]);
  expect(result).toStrictEqual({});
  expect(schema.output.parse(result)).toStrictEqual({});
});
