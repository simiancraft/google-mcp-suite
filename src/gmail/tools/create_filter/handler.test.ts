import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { create_filter } from './index.js';

const { handler, schema } = create_filter;
const action = { addLabelIds: ['Label_1', 'STARRED'], removeLabelIds: ['INBOX'] };

it('transcribes create_filter and rejects incompatible criteria and REST-only fields', () => {
  expect(create_filter.source).toBe(
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/create_filter',
  );
  expect(create_filter.annotations).toEqual({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  });
  expect(schema.input.safeParse({ action }).success).toBe(false);
  expect(schema.input.safeParse({ criteria: {} }).success).toBe(false);
  expect(
    schema.input.safeParse({ criteria: {}, action: { forward: 'a@example.com' } }).success,
  ).toBe(false);
  for (const criteria of [
    { query: 'a', containWords: ['a'] },
    { query: 'a', doesNotContainWords: ['b'] },
    { size: 1 },
    { sizeComparison: 'LARGER' },
    { size: 1, sizeComparison: 'larger' },
    { negatedQuery: 'a' },
    { excludeChats: true },
    { from: 'Name <a@example.com>' },
  ])
    expect(schema.input.safeParse({ criteria, action }).success).toBe(false);
});

it('translates word lists and size comparisons and returns the created filter', async () => {
  const create = mock(
    async ({ requestBody }: gmail_v1.Params$Resource$Users$Settings$Filters$Create) => ({
      data: { id: 'F1', ...requestBody },
    }),
  );
  const gmail = { users: { settings: { filters: { create } } } } as unknown as gmail_v1.Gmail;
  const common = {
    from: 'a@example.com',
    to: 'Team',
    subject: 'Report',
    hasAttachment: false,
    size: 100,
  };
  const args = schema.input.parse({
    criteria: {
      ...common,
      containWords: ['alpha', 'beta'],
      doesNotContainWords: ['old', 'draft'],
      sizeComparison: 'LARGER',
    },
    action,
  });
  const result = await handler(gmail, args);
  expect(create.mock.calls).toEqual([
    [
      {
        userId: 'me',
        requestBody: {
          criteria: {
            ...common,
            query: '{"alpha" "beta"}',
            negatedQuery: '{"old" "draft"}',
            sizeComparison: 'larger',
          },
          action,
        },
      },
    ],
  ]);
  expect(schema.output.parse(result)).toEqual({ id: 'F1', ...args });
});

it('passes a Gmail query through with other criteria', async () => {
  const criteria = { query: 'filename:pdf OR subject:invoice', from: 'Billing' };
  const create = mock(async () => ({ data: { id: 'F2', criteria, action } }));
  const gmail = { users: { settings: { filters: { create } } } } as unknown as gmail_v1.Gmail;
  const result = await handler(gmail, schema.input.parse({ criteria, action }));
  expect(create).toHaveBeenCalledWith({ userId: 'me', requestBody: { criteria, action } });
  expect(schema.output.parse(result)).toEqual({ id: 'F2', criteria, action });
});

it('round-trips an explicit unspecified size comparison', async () => {
  const criteria = { size: 100, sizeComparison: 'unspecified' };
  const create = mock(async () => ({ data: { id: 'F3', criteria, action } }));
  const gmail = { users: { settings: { filters: { create } } } } as unknown as gmail_v1.Gmail;
  const args = schema.input.parse({
    criteria: { size: 100, sizeComparison: 'SIZE_COMPARISON_UNSPECIFIED' },
    action,
  });
  const result = await handler(gmail, args);
  expect(create).toHaveBeenCalledWith({ userId: 'me', requestBody: { criteria, action } });
  expect(schema.output.parse(result)).toEqual({ id: 'F3', ...args });
});
