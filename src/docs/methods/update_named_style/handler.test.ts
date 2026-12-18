import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

describe('update_named_style', () => {
  const selector = { documentId: 'D1', namedStyleType: 'HEADING_2' };
  for (const { name, address, changes, expected, fields } of [
    {
      name: 'text only',
      address: {},
      changes: { textStyle: { bold: false, fontSize: 16 } },
      expected: { textStyle: { bold: false, fontSize: { magnitude: 16, unit: 'PT' } } },
      fields: 'namedStyleType,textStyle,textStyle.bold,textStyle.fontSize',
    },
    {
      name: 'paragraph only',
      address: { tabId: 't.1' },
      changes: { paragraphStyle: { spaceAbove: 0, keepWithNext: false } },
      expected: {
        paragraphStyle: { spaceAbove: { magnitude: 0, unit: 'PT' }, keepWithNext: false },
      },
      fields: 'namedStyleType,paragraphStyle,paragraphStyle.spaceAbove,paragraphStyle.keepWithNext',
    },
    {
      name: 'both groups',
      address: {},
      changes: { textStyle: { italic: false }, paragraphStyle: { indentStart: 12 } },
      expected: {
        textStyle: { italic: false },
        paragraphStyle: { indentStart: { magnitude: 12, unit: 'PT' } },
      },
      fields: 'namedStyleType,textStyle,textStyle.italic,paragraphStyle,paragraphStyle.indentStart',
    },
  ]) {
    it(`updates ${name} with a relative mask`, async () => {
      const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
      const docs = {
        documents: {
          batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
            calls.push(params);
            return { data: { documentId: 'D1', writeControl: { requiredRevisionId: 'rev-4' } } };
          },
        },
      } as unknown as docs_v1.Docs;
      const result = await handler(
        docs,
        schema.input.parse({ ...selector, ...address, ...changes }),
      );
      expect(calls).toStrictEqual([
        {
          documentId: 'D1',
          requestBody: {
            requests: [
              {
                updateNamedStyle: {
                  ...address,
                  namedStyle: { namedStyleType: 'HEADING_2', ...expected },
                  fields,
                },
              },
            ],
          },
        },
      ]);
      expect(schema.output.parse(result)).toEqual({ documentId: 'D1', revisionId: 'rev-4' });
    });
  }

  it('rejects missing or invalid selectors, empty groups, and unknown fields', () => {
    const textStyle = { bold: true };
    for (const input of [
      { documentId: 'D1', textStyle },
      { ...selector, namedStyleType: 'HEADING_7', textStyle },
      selector,
      { ...selector, textStyle: {} },
      { ...selector, textStyle, paragraphStyle: {} },
      { ...selector, textStyle, fields: '*' },
      { ...selector, textStyle: { ...textStyle, typo: true } },
      { ...selector, paragraphStyle: { namedStyleType: 'TITLE' } },
    ]) {
      expect(schema.input.safeParse(input).success).toBe(false);
    }
  });
});
