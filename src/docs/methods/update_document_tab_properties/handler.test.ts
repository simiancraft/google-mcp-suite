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

describe('update_document_tab_properties', () => {
  it('targets one tab and masks only the edited fields, including zero and empty values', async () => {
    const captured: Captured = {};
    const tabProperties = { parentTabId: '', index: 0, iconEmoji: '' };
    const result = await handler(
      fakeDocs(captured, { writeControl: { requiredRevisionId: 'r3' } }),
      schema.input.parse({ documentId: 'D', tabId: 't.2', tabProperties }),
    );
    expect(captured.params).toEqual({
      documentId: 'D',
      requestBody: {
        requests: [
          {
            updateDocumentTabProperties: {
              tabProperties: { tabId: 't.2', ...tabProperties },
              fields: 'parentTabId,index,iconEmoji',
            },
          },
        ],
      },
    });
    expect(schema.output.parse(result)).toEqual({ documentId: 'D', revisionId: 'r3' });
  });
  it('rejects missing targets, empty edits, and attempts to change the ID', () => {
    for (const input of [
      { tabProperties: { title: 'Notes' } },
      { tabId: '', tabProperties: { title: 'Notes' } },
      { tabId: 't.2', tabProperties: {} },
      { tabId: 't.2', tabProperties: { tabId: 't.3' } },
    ]) {
      expect(schema.input.safeParse({ documentId: 'D', ...input }).success).toBe(false);
    }
  });
});
