import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { methods } from '../registry.js';

describe('reject_suggestion', () => {
  const { handler, schema } = methods.reject_suggestion;
  const input = { documentId: 'D1', suggestionId: 's1' };

  it('sends one rejectSuggestion request and returns the reported outcome', async () => {
    const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
    const suggestionResponse = { rejectedSuggestionIds: ['s1', 's2'] };
    const docs = {
      documents: {
        batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
          calls.push(params);
          return {
            data: {
              suggestionResponses: [suggestionResponse],
              writeControl: { requiredRevisionId: 'rev-2' },
            },
          };
        },
      },
    } as unknown as docs_v1.Docs;
    const result = await handler(docs, schema.input.parse(input));
    expect(calls).toStrictEqual([
      {
        documentId: 'D1',
        requestBody: { requests: [{ rejectSuggestion: { suggestionId: 's1' } }] },
      },
    ]);
    expect(schema.output.parse(result)).toEqual({
      documentId: 'D1',
      revisionId: 'rev-2',
      suggestionResponse,
    });
  });

  it('requires both IDs', () => {
    for (const id of [undefined, '']) {
      expect(schema.input.safeParse({ ...input, documentId: id }).success).toBe(false);
      expect(schema.input.safeParse({ ...input, suggestionId: id }).success).toBe(false);
    }
  });

  it('propagates an upstream rejection', async () => {
    const error = new Error('Forbidden');
    const docs = {
      documents: {
        batchUpdate: async () => {
          throw error;
        },
      },
    } as unknown as docs_v1.Docs;
    await expect(handler(docs, schema.input.parse(input))).rejects.toBe(error);
  });
});
