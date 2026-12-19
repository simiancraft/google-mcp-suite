import { expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

const input = {
  documentId: 'doc',
  dropdownId: 'chip',
  dropdownProperties: { selectedOptionId: 'dropdownItem.ab' },
};

it('rejects a server-populated display label', () => {
  expect(
    schema.input.safeParse({
      ...input,
      dropdownProperties: { ...input.dropdownProperties, displayValue: 'A' },
    }).success,
  ).toBe(false);
});

it('targets only the selection on the first tab by default', async () => {
  const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
  const docs = {
    documents: {
      batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
        calls.push(params);
        return { data: { writeControl: { requiredRevisionId: 'r2' } } };
      },
    },
  } as unknown as docs_v1.Docs;
  const result = await handler(docs, schema.input.parse(input));
  expect(calls).toStrictEqual([
    {
      documentId: 'doc',
      requestBody: {
        requests: [
          {
            updateDropdownProperties: {
              dropdownId: 'chip',
              dropdownProperties: input.dropdownProperties,
              fields: 'selectedOptionId',
            },
          },
        ],
      },
    },
  ]);
  expect(schema.output.parse(result)).toStrictEqual({ documentId: 'doc', revisionId: 'r2' });
});
