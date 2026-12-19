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

describe('insert_table', () => {
  it('inserts at a location when an index is given', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDocs(captured, { documentId: 'D1', writeControl: { requiredRevisionId: 'rev-7' } }),
      { documentId: 'D1', rows: 3, columns: 2, index: 25 },
    );
    expect(captured.params).toEqual({
      documentId: 'D1',
      requestBody: {
        requests: [{ insertTable: { location: { index: 25 }, rows: 3, columns: 2 } }],
      },
    });
    expect(result).toEqual({ documentId: 'D1', revisionId: 'rev-7' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('appends at the end of the body when the index is omitted', async () => {
    const captured: Captured = {};
    await handler(fakeDocs(captured, {}), { documentId: 'D2', rows: 1, columns: 4 });
    expect(captured.params?.requestBody?.requests?.[0]).toEqual({
      insertTable: { endOfSegmentLocation: {}, rows: 1, columns: 4 },
    });
  });

  it.each([
    [
      'tab header',
      { segmentId: 'h1', tabId: 't.2', index: 0 },
      { location: { index: 0, segmentId: 'h1', tabId: 't.2' } },
    ],
    [
      'tab footer',
      { segmentId: 'f1', tabId: 't.2' },
      { endOfSegmentLocation: { segmentId: 'f1', tabId: 't.2' } },
    ],
    ['header', { segmentId: 'h1', index: 0 }, { location: { index: 0, segmentId: 'h1' } }],
    ['footer', { segmentId: 'f1' }, { endOfSegmentLocation: { segmentId: 'f1' } }],
  ] as const)('targets the %s segment', async (_, address, expected) => {
    const captured: Captured = {};
    const input = schema.input.parse({ documentId: 'D1', rows: 2, columns: 3, ...address });
    const result = await handler(fakeDocs(captured, { documentId: 'D1' }), input);
    expect(captured.params).toEqual({
      documentId: 'D1',
      requestBody: { requests: [{ insertTable: { rows: 2, columns: 3, ...expected } }] },
    });
    schema.output.parse(result);
  });

  it('rejects body index zero and negative indices in any segment', () => {
    const table = { documentId: 'D1', rows: 2, columns: 3 };
    for (const address of [
      { index: 0 },
      { index: 0, segmentId: '' },
      { index: -1 },
      { index: -1, segmentId: 'h1' },
    ]) {
      expect(schema.input.safeParse({ ...table, ...address }).success).toBe(false);
    }
  });

  it('rejects a zero-row table at the schema', () => {
    const parsed = schema.input.safeParse({ documentId: 'D3', rows: 0, columns: 1 });
    expect(parsed.success).toBe(false);
  });
});
