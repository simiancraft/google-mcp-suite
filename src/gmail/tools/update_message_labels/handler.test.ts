import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

for (const changes of [
  { addLabelIds: ['Label_1'], removeLabelIds: ['INBOX'] },
  { addLabelIds: ['Label_1'] },
  { removeLabelIds: ['INBOX'] },
]) {
  it(`update_message_labels sends one modify request for ${Object.keys(changes).join(' and ')}`, async () => {
    const labelIds = [
      'STARRED',
      ...(changes.addLabelIds ?? []),
      ...(changes.removeLabelIds ? [] : ['INBOX']),
    ];
    const modify = mock(async (_params: gmail_v1.Params$Resource$Users$Messages$Modify) => ({
      data: { id: 'M1', labelIds, threadId: 'T1' },
    }));
    const gmail = { users: { messages: { modify } } } as unknown as gmail_v1.Gmail;
    const result = await handler(gmail, schema.input.parse({ messageId: 'M1', ...changes }));
    expect(modify.mock.calls).toStrictEqual([[{ userId: 'me', id: 'M1', requestBody: changes }]]);
    expect(schema.output.parse(result)).toEqual({ messageId: 'M1', labelIds });
  });
}

it('returns an empty label set when Gmail omits the repeated field', async () => {
  const modify = async () => ({ data: {} });
  const gmail = { users: { messages: { modify } } } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, { messageId: 'M1', removeLabelIds: ['INBOX'] });
  expect(schema.output.parse(result)).toEqual({ messageId: 'M1', labelIds: [] });
});

it('requires a message and at least one permitted label change', () => {
  expect(schema.input.safeParse({ addLabelIds: ['INBOX'] }).success).toBe(false);
  for (const changes of [
    {},
    { addLabelIds: [], removeLabelIds: [] },
    { addLabelIds: ['INBOX', 'SPAM'] },
    { removeLabelIds: ['TRASH'] },
  ]) {
    expect(schema.input.safeParse({ messageId: 'M1', ...changes }).success).toBe(false);
  }
});
