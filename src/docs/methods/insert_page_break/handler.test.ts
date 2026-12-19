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

describe('insert_page_break', () => {
  it.each([
    [{ tabId: 't.2', index: 3 }, { location: { tabId: 't.2', index: 3 } }],
    [{ tabId: 't.2' }, { endOfSegmentLocation: { tabId: 't.2' } }],
  ] as const)('targets a tab with %j', async (address, expected) => {
    const captured: Captured = {};
    const args = schema.input.parse({ documentId: 'D1', ...address });
    const result = await handler(fakeDocs(captured, {}), args);
    expect(captured.params?.requestBody?.requests).toEqual([{ insertPageBreak: { ...expected } }]);
    schema.output.parse(result);
  });

  it('appends at the end of the body when no index is given', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDocs(captured, { documentId: 'D1', writeControl: { requiredRevisionId: 'rev-2' } }),
      { documentId: 'D1' },
    );
    expect(captured.params).toEqual({
      documentId: 'D1',
      requestBody: { requests: [{ insertPageBreak: { endOfSegmentLocation: {} } }] },
    });
    expect(result).toEqual({ documentId: 'D1', revisionId: 'rev-2' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('inserts at an explicit index', async () => {
    const captured: Captured = {};
    await handler(fakeDocs(captured, {}), { documentId: 'D2', index: 7 });
    expect(captured.params?.requestBody?.requests).toEqual([
      { insertPageBreak: { location: { index: 7 } } },
    ]);
  });

  it('rejects index 0 at the schema (body content starts at 1)', () => {
    expect(schema.input.safeParse({ documentId: 'D3', index: 0 }).success).toBe(false);
  });
});
