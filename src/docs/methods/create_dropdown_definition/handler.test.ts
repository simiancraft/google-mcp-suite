import { expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

it('create_dropdown_definition defaults to the first tab', async () => {
  const input = {
    dropdownDefinition: {
      dropdownDefinitionId: 'kix.first',
      dropdownDefinitionProperties: { options: [{ displayValue: 'Yes' }, { displayValue: 'No' }] },
    },
  };
  const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
  const docs = {
    documents: {
      batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
        calls.push(params);
        return {
          data: {
            replies: [
              {
                createDropdownDefinition: {
                  dropdownDefinition: { dropdownDefinitionId: 'kix.first' },
                },
              },
            ],
          },
        };
      },
    },
  } as unknown as docs_v1.Docs;
  const result = await handler(docs, schema.input.parse({ documentId: 'D1', ...input }));
  expect(calls).toStrictEqual([
    { documentId: 'D1', requestBody: { requests: [{ createDropdownDefinition: input }] } },
  ]);
  expect(schema.output.parse(result)).toEqual({
    documentId: 'D1',
    dropdownDefinitionId: 'kix.first',
  });
});

it.each([1, 51])('rejects %i options', (count) => {
  const options = Array.from({ length: count }, () => ({ displayValue: 'Yes' }));
  expect(
    schema.input.safeParse({
      documentId: 'D1',
      dropdownDefinition: { dropdownDefinitionProperties: { options } },
    }).success,
  ).toBe(false);
});
