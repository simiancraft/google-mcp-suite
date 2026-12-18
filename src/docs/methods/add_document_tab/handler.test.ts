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

describe('add_document_tab', () => {
  it('passes initial properties and returns the created ID', async () => {
    const captured: Captured = {};
    const tabProperties = { title: 'Notes', parentTabId: 't.1', index: 0, iconEmoji: '📝' };
    const result = await handler(
      fakeDocs(captured, {
        replies: [{ addDocumentTab: { tabProperties: { tabId: 't.2' } } }],
        writeControl: { requiredRevisionId: 'r2' },
      }),
      schema.input.parse({ documentId: 'D', tabProperties }),
    );
    expect(captured.params).toEqual({
      documentId: 'D',
      requestBody: { requests: [{ addDocumentTab: { tabProperties } }] },
    });
    expect(schema.output.parse(result)).toEqual({
      documentId: 'D',
      revisionId: 'r2',
      tabId: 't.2',
    });
  });
  it('allows defaults and handles a missing reply', async () => {
    const captured: Captured = {};
    const result = await handler(fakeDocs(captured, {}), schema.input.parse({ documentId: 'D' }));
    expect(captured.params).toEqual({
      documentId: 'D',
      requestBody: { requests: [{ addDocumentTab: { tabProperties: {} } }] },
    });
    expect(schema.output.parse(result).tabId).toBe('');
  });
  it('rejects invalid positions and output-only depth', () => {
    for (const tabProperties of [{ index: -1 }, { index: 1.5 }, { nestingLevel: 1 }]) {
      expect(schema.input.safeParse({ documentId: 'D', tabProperties }).success).toBe(false);
    }
  });
});
