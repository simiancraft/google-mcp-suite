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

describe('delete_positioned_object', () => {
  it('deletes by object id', async () => {
    const captured: Captured = {};
    const result = await handler(fakeDocs(captured, { documentId: 'D1' }), {
      documentId: 'D1',
      objectId: 'kix.po1',
    });
    expect(captured.params).toStrictEqual({
      documentId: 'D1',
      requestBody: { requests: [{ deletePositionedObject: { objectId: 'kix.po1' } }] },
    });
    expect(result).toEqual({ documentId: 'D1' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('rejects an empty objectId at the schema', () => {
    expect(schema.input.safeParse({ documentId: 'D2', objectId: '' }).success).toBe(false);
  });

  it('targets a specific tab at the request level', async () => {
    const captured: Captured = {};
    const tabId = 't.1';
    const request = { objectId: 'po1', tabId };
    const args = schema.input.parse({ documentId: 'D1', ...request });
    const result = await handler(fakeDocs(captured, { documentId: 'D1' }), args);
    expect(captured.params).toStrictEqual({
      documentId: 'D1',
      requestBody: { requests: [{ deletePositionedObject: request }] },
    });
    schema.output.parse(result);
  });

  it('rejects malformed tabId', () => {
    for (const tabId of ['', 1]) {
      expect(schema.input.safeParse({ documentId: 'D1', objectId: 'po1', tabId }).success).toBe(
        false,
      );
    }
  });
});
