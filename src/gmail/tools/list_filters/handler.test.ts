import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { list_filters } from './index.js';

const { handler, schema } = list_filters;
function stub(filter?: gmail_v1.Schema$Filter[]) {
  const list = mock(async (_params: gmail_v1.Params$Resource$Users$Settings$Filters$List) => ({
    data: { filter },
  }));
  const gmail = { users: { settings: { filters: { list } } } } as unknown as gmail_v1.Gmail;
  return { gmail, list };
}

it('transcribes list_filters and validates pagination', async () => {
  expect(list_filters.source).toBe(
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/list_filters',
  );
  expect(list_filters.annotations).toEqual({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  });
  expect(schema.input.parse({ pageSize: 50 })).toEqual({ pageSize: 50 });
  for (const pageSize of [0, 1.5, 51])
    expect(schema.input.safeParse({ pageSize }).success).toBe(false);
  const { gmail, list } = stub();
  await expect(handler(gmail, { pageToken: 'bad' })).rejects.toThrow('pageToken');
  expect(list).not.toHaveBeenCalled();
});

it('returns an empty page without a token', async () => {
  const { gmail, list } = stub();
  expect(schema.output.parse(await handler(gmail, {}))).toStrictEqual({ filters: [] });
  expect(list.mock.calls).toEqual([[{ userId: 'me' }]]);
});

it('traverses every filter once with a default page and changing page sizes', async () => {
  const all = Array.from({ length: 25 }, (_, i) => ({ id: String(i) }));
  const { gmail, list } = stub(all);
  const first = schema.output.parse(await handler(gmail, {}));
  expect(first.filters).toHaveLength(20);
  const second = schema.output.parse(
    await handler(gmail, { pageSize: 2, pageToken: first.nextPageToken }),
  );
  expect(second.filters).toHaveLength(2);
  const last = schema.output.parse(
    await handler(gmail, { pageSize: 3, pageToken: second.nextPageToken }),
  );
  expect(last).not.toHaveProperty('nextPageToken');
  expect([...first.filters, ...second.filters, ...last.filters].map((f) => f.id)).toEqual(
    all.map((f) => f.id),
  );
  expect(list.mock.calls).toEqual(Array(3).fill([{ userId: 'me' }]));
});

it('projects REST searches and omits REST-only fields', async () => {
  const { gmail } = stub([
    {
      id: 'F1',
      criteria: {
        query: 'a OR b',
        negatedQuery: 'c',
        size: 5,
        sizeComparison: 'smaller',
        excludeChats: true,
      },
      action: { forward: 'a@example.com', removeLabelIds: ['INBOX'] },
    },
  ]);
  expect(schema.output.parse(await handler(gmail, {}))).toEqual({
    filters: [
      {
        id: 'F1',
        criteria: { query: '(a OR b) -(c)', size: 5, sizeComparison: 'SMALLER' },
        action: { removeLabelIds: ['INBOX'] },
      },
    ],
  });
});

it('preserves a braced Gmail query with non-JSON escapes', async () => {
  const criteria = { query: '{"a\\+b"}' };
  const { gmail, list } = stub([{ id: 'F2', criteria }]);
  expect(schema.output.parse(await handler(gmail, {}))).toEqual({
    filters: [{ id: 'F2', criteria, action: {} }],
  });
  expect(list.mock.calls).toEqual([[{ userId: 'me' }]]);
});
