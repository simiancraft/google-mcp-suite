import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

describe('insert_rich_link', () => {
  const uri = 'https://docs.google.com/document/d/abc/edit';
  const input = { documentId: 'D1', uri };

  for (const [label, address] of [
    ['inside another tab', { location: { index: 2, tabId: 't.2' } }],
    ['in another tab footer', { endOfSegmentLocation: { segmentId: 'f1', tabId: 't.2' } }],
    ['inside a paragraph', { location: { index: 7 } }],
    ['at the start of a header', { location: { index: 0, segmentId: 'header' } }],
    ['at the end of a footnote', { endOfSegmentLocation: { segmentId: 'footnote' } }],
    ['at the end of the body by default', {}],
  ] as const) {
    it(`inserts ${label}`, async () => {
      const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
      const docs = {
        documents: {
          batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
            calls.push(params);
            return { data: { documentId: 'D1', writeControl: { requiredRevisionId: 'rev-2' } } };
          },
        },
      } as unknown as docs_v1.Docs;
      const result = await handler(docs, schema.input.parse({ ...input, ...address }));
      const expected = Object.keys(address).length ? address : { endOfSegmentLocation: {} };
      expect(calls).toEqual([
        {
          documentId: 'D1',
          requestBody: {
            requests: [{ insertRichLink: { richLinkProperties: { uri }, ...expected } }],
          },
        },
      ]);
      expect(schema.output.parse(result)).toEqual({ documentId: 'D1', revisionId: 'rev-2' });
    });
  }

  it('rejects missing or invalid identifiers and malformed or conflicting addresses', () => {
    for (const args of [
      { documentId: 'D1' },
      { uri },
      { ...input, uri: 'invalid' },
      { ...input, location: { index: 0 } },
      { ...input, location: { index: 1, unknown: true } },
      { ...input, endOfSegmentLocation: { index: 1 } },
      { ...input, location: { index: 1 }, endOfSegmentLocation: {} },
    ]) {
      expect(schema.input.safeParse(args).success).toBe(false);
    }
  });
});
