import { expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('update_dropdown_definition_properties defaults to the first tab', async () => {
  const input = {
    dropdownDefinitionId: 'kix.first',
    dropdownDefinitionProperties: { title: 'Decision' },
  };
  const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
  const docs = {
    documents: {
      batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
        calls.push(params);
        return { data: { replies: [{}] } };
      },
    },
  } as unknown as docs_v1.Docs;
  const result = await handler(docs, schema.input.parse({ documentId: 'D1', ...input }));
  expect(calls).toStrictEqual([
    {
      documentId: 'D1',
      requestBody: {
        requests: [{ updateDropdownDefinitionProperties: { ...input, fields: 'title' } }],
      },
    },
  ]);
  expect(schema.output.parse(result)).toEqual({ documentId: 'D1' });
});

it('requires a nonempty field mask', () => {
  expect(
    schema.input.safeParse({
      documentId: 'D1',
      dropdownDefinitionId: 'kix.first',
      dropdownDefinitionProperties: {},
    }).success,
  ).toBe(false);
});
