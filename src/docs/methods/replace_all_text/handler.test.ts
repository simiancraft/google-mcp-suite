import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: docs_v1.Params$Resource$Documents$Batchupdate };

function fakeDocs(
  captured: Captured,
  data: docs_v1.Schema$BatchUpdateDocumentResponse,
): docs_v1.Docs {
  return {
    documents: {
      batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as docs_v1.Docs;
}

describe('replace_all_text', () => {
  it('replaces matches and reports the count', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDocs(captured, {
        documentId: 'D1',
        replies: [{ replaceAllText: { occurrencesChanged: 3 } }],
        writeControl: { requiredRevisionId: 'rev-9' },
      }),
      {
        documentId: 'D1',
        containsText: { text: 'colour', matchCase: true },
        replaceText: 'color',
      },
    );
    expect(captured.params).toStrictEqual({
      documentId: 'D1',
      requestBody: {
        requests: [
          {
            replaceAllText: {
              containsText: { text: 'colour', matchCase: true },
              replaceText: 'color',
            },
          },
        ],
      },
    });
    expect(result).toEqual({ documentId: 'D1', occurrencesChanged: 3, revisionId: 'rev-9' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('reports zero when nothing matches and an empty reply comes back', async () => {
    const captured: Captured = {};
    const result = await handler(fakeDocs(captured, { documentId: 'D2', replies: [{}] }), {
      documentId: 'D2',
      containsText: { text: 'absent' },
      replaceText: '',
    });
    expect(result).toEqual({ documentId: 'D2', occurrencesChanged: 0 });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('targets multiple tabs at the request level', async () => {
    const captured: Captured = {};
    const tabsCriteria = { tabIds: ['t.1', 't.2'] };
    const request = {
      containsText: { text: 'old', matchCase: true },
      replaceText: 'new',
      tabsCriteria,
    };
    const args = schema.input.parse({ documentId: 'D1', ...request });
    const result = await handler(fakeDocs(captured, { documentId: 'D1' }), args);
    expect(captured.params).toStrictEqual({
      documentId: 'D1',
      requestBody: { requests: [{ replaceAllText: request }] },
    });
    schema.output.parse(result);
  });

  it('rejects malformed tabsCriteria', () => {
    for (const tabsCriteria of [
      {},
      { tabIds: [] },
      { tabIds: [''] },
      { tabIds: 't.1' },
      { tabIds: ['t.1'], extra: true },
    ]) {
      expect(schema.input.shape.tabsCriteria.safeParse(tabsCriteria).success).toBe(false);
    }
  });
});
