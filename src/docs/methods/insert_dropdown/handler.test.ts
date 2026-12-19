import { expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

const input = { documentId: 'doc', dropdownDefinitionId: 'kix.ab', tabId: 't.2' };

it('rejects body index zero', () => {
  expect(schema.input.safeParse({ ...input, index: 0 }).success).toBe(false);
});

it('appends with the default selection when index and option are omitted', async () => {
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
            insertDropdown: {
              dropdownDefinitionId: 'kix.ab',
              endOfSegmentLocation: { tabId: 't.2' },
            },
          },
        ],
      },
    },
  ]);
  expect(schema.output.parse(result)).toStrictEqual({ documentId: 'doc', revisionId: 'r2' });
});
