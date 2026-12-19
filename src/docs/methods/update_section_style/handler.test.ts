import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { SectionStyle } from '../../entities/SectionStyle.js';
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

describe('update_section_style', () => {
  it('entity keys are REST field names (the mask is built from them)', () => {
    const keys = Object.keys(SectionStyle.shape);
    // Compile pin: fails to compile if an entity key is not a
    // Schema$SectionStyle field name.
    const restKeys: (keyof docs_v1.Schema$SectionStyle)[] =
      keys as (keyof typeof SectionStyle.shape)[];
    expect(restKeys).toEqual(keys as (keyof typeof SectionStyle.shape)[]);
  });

  it('builds column properties and margins with PT dimensions and derives the mask', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDocs(captured, { documentId: 'D1', writeControl: { requiredRevisionId: 'rev-9' } }),
      {
        documentId: 'D1',
        range: { startIndex: 1, endIndex: 40 },
        sectionStyle: {
          columnProperties: [{ width: 216, paddingEnd: 18 }, {}],
          columnSeparatorStyle: 'BETWEEN_EACH_COLUMN',
          marginLeft: 36,
        },
      },
    );
    expect(captured.params).toEqual({
      documentId: 'D1',
      requestBody: {
        requests: [
          {
            updateSectionStyle: {
              range: { startIndex: 1, endIndex: 40 },
              sectionStyle: {
                columnProperties: [
                  {
                    width: { magnitude: 216, unit: 'PT' },
                    paddingEnd: { magnitude: 18, unit: 'PT' },
                  },
                  {},
                ],
                columnSeparatorStyle: 'BETWEEN_EACH_COLUMN',
                marginLeft: { magnitude: 36, unit: 'PT' },
              },
              fields: 'columnProperties,columnSeparatorStyle,marginLeft',
            },
          },
        ],
      },
    });
    expect(result).toEqual({ documentId: 'D1', revisionId: 'rev-9' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('sends a lone content direction change with a single-field mask', async () => {
    const captured: Captured = {};
    await handler(fakeDocs(captured, {}), {
      documentId: 'D2',
      range: { startIndex: 1, endIndex: 5 },
      sectionStyle: { contentDirection: 'RIGHT_TO_LEFT' },
    });
    expect(captured.params?.requestBody?.requests?.[0]?.updateSectionStyle).toEqual({
      range: { startIndex: 1, endIndex: 5 },
      sectionStyle: { contentDirection: 'RIGHT_TO_LEFT' },
      fields: 'contentDirection',
    });
  });

  const target = { documentId: 'D5', range: { tabId: 't.1', startIndex: 12, endIndex: 13 } };
  for (const [field, value] of [
    ['pageNumberStart', 17],
    ['flipPageOrientation', true],
    ['useFirstPageHeaderFooter', true],
  ] as const) {
    it(`sets only ${field} on the supplied range`, async () => {
      const captured: Captured = {};
      const sectionStyle = { [field]: value };
      const result = await handler(
        fakeDocs(captured, {}),
        schema.input.parse({ ...target, sectionStyle }),
      );
      expect(captured.params).toStrictEqual({
        documentId: target.documentId,
        requestBody: {
          requests: [{ updateSectionStyle: { range: target.range, sectionStyle, fields: field } }],
        },
      });
      schema.output.parse(result);
    });

    it(`rejects invalid values and resets for ${field}`, () => {
      for (const invalid of [
        null,
        undefined,
        String(value),
        field === 'pageNumberStart' ? true : 1,
      ]) {
        expect(
          schema.input.safeParse({ ...target, sectionStyle: { [field]: invalid } }).success,
        ).toBe(false);
      }
      expect(
        schema.input.safeParse({
          ...target,
          sectionStyle: { marginTop: 12 },
          resetFields: [field],
        }).success,
      ).toBe(false);
    });
  }

  it('rejects fractional and out-of-range page numbers', () => {
    for (const pageNumberStart of [1.5, -2147483649, 2147483648]) {
      expect(SectionStyle.safeParse({ pageNumberStart }).success).toBe(false);
    }
  });

  it('preserves false, point conversions, and revision control in a combined edit', async () => {
    const captured: Captured = {};
    const writeControl = { requiredRevisionId: 'rev-8' };
    const settings = {
      pageNumberStart: 17,
      flipPageOrientation: false,
      useFirstPageHeaderFooter: false,
    };
    const result = await handler(
      fakeDocs(captured, { writeControl: { requiredRevisionId: 'rev-9' } }),
      schema.input.parse({ ...target, writeControl, sectionStyle: { ...settings, marginTop: 36 } }),
    );
    expect(captured.params).toStrictEqual({
      documentId: target.documentId,
      requestBody: {
        writeControl,
        requests: [
          {
            updateSectionStyle: {
              range: target.range,
              sectionStyle: { ...settings, marginTop: { magnitude: 36, unit: 'PT' } },
              fields: 'pageNumberStart,flipPageOrientation,useFirstPageHeaderFooter,marginTop',
            },
          },
        ],
      },
    });
    expect(schema.output.parse(result)).toEqual({
      documentId: target.documentId,
      revisionId: 'rev-9',
    });
  });

  it('rejects an empty style object at the schema', () => {
    const parsed = schema.input.safeParse({
      documentId: 'D3',
      range: { startIndex: 1, endIndex: 2 },
      sectionStyle: {},
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects more than three columns at the schema', () => {
    const parsed = schema.input.safeParse({
      documentId: 'D4',
      range: { startIndex: 1, endIndex: 2 },
      sectionStyle: { columnProperties: [{}, {}, {}, {}] },
    });
    expect(parsed.success).toBe(false);
  });
});
