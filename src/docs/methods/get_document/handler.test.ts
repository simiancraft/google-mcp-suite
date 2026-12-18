import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import type { StructuralElement } from '../../entities/StructuralElement.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: docs_v1.Params$Resource$Documents$Get };

function fakeDocs(captured: Captured, data: docs_v1.Schema$Document): docs_v1.Docs {
  return {
    documents: {
      get: async (params: docs_v1.Params$Resource$Documents$Get) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as docs_v1.Docs;
}

describe('get_document', () => {
  it('gets the document and projects body blocks to text with indices', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDocs(captured, {
        documentId: 'D1',
        title: 'Notes',
        revisionId: 'rev-7',
        body: {
          content: [
            { endIndex: 1, sectionBreak: {} },
            {
              startIndex: 1,
              endIndex: 14,
              paragraph: {
                elements: [
                  { textRun: { content: 'Hello ' } },
                  { textRun: { content: 'world.\n' } },
                ],
              },
            },
            { startIndex: 14, endIndex: 20, table: { rows: 2, columns: 3 } },
          ],
        },
      }),
      { documentId: 'D1' },
    );
    expect(captured.params).toStrictEqual({ documentId: 'D1' });
    expect(result).toEqual({
      documentId: 'D1',
      title: 'Notes',
      revisionId: 'rev-7',
      content: [
        { endIndex: 1, type: 'sectionBreak' },
        {
          startIndex: 1,
          endIndex: 14,
          type: 'paragraph',
          text: 'Hello world.\n',
          textRuns: [
            { startIndex: 1, endIndex: 7, content: 'Hello ' },
            { startIndex: 7, endIndex: 14, content: 'world.\n' },
          ],
        },
        { startIndex: 14, endIndex: 20, type: 'table', rows: 2, columns: 3 },
      ],
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('forwards explicit false and keeps the first tab at the root', async () => {
    const captured: Captured = {};
    const params = { documentId: 'D1', includeTabsContent: false };
    const docs = fakeDocs(captured, { documentId: 'D1', body: { content: [] } });
    const result = schema.output.parse(await handler(docs, schema.input.parse(params)));
    expect(captured.params).toStrictEqual(params);
    expect(result.content).toEqual([]);
    expect(result).not.toHaveProperty('tabs');
  });

  it('keeps indexed bodies, nested cells, and segments in their own tabs', async () => {
    const captured: Captured = {};
    const params = {
      documentId: 'D1',
      includeTabsContent: true,
      suggestionsViewMode: 'SUGGESTIONS_INLINE',
    };
    const identity = { documentId: 'D1', title: 'Notes', revisionId: 'rev-7' };
    const block = (startIndex: number, text: string) => ({
      startIndex,
      endIndex: startIndex + text.length,
      paragraph: { elements: [{ textRun: { content: text } }] },
    });
    const table = (
      element: docs_v1.Schema$StructuralElement,
    ): docs_v1.Schema$StructuralElement => ({
      table: { tableRows: [{ tableCells: [{ content: [element] }] }] },
    });
    const cell = {
      startIndex: 9,
      endIndex: 13,
      paragraph: {
        elements: [
          { textRun: { content: '😀' } },
          { startIndex: 11, endIndex: 13, inlineObjectElement: {} },
        ],
      },
    };
    const docs = fakeDocs(captured, {
      ...identity,
      tabs: [
        {
          tabProperties: { tabId: 'a', title: 'First' },
          documentTab: { body: { content: [block(1, 'A')] } },
          childTabs: [
            {
              tabProperties: { tabId: 'c', title: 'Child' },
              childTabs: [],
              documentTab: {
                body: { content: [block(1, 'C'), table(table(cell))] },
                headers: { h: { content: [block(0, 'H')] } },
                footers: { f: { content: [block(0, 'F')] } },
                footnotes: { n: { content: [block(0, 'N')] } },
              },
            },
            { tabProperties: { tabId: 'empty' } },
          ],
        },
        {
          tabProperties: { tabId: 'b', title: 'Second' },
          documentTab: { body: { content: [block(1, 'B')] } },
        },
      ],
    });

    const result = schema.output.parse(await handler(docs, schema.input.parse(params)));
    expect(captured.params).toStrictEqual(params);
    const paragraph = (startIndex: number, text: string): StructuralElement => ({
      type: 'paragraph',
      startIndex,
      endIndex: startIndex + text.length,
      text,
      textRuns: [{ startIndex, endIndex: startIndex + text.length, content: text }],
    });
    const nested = (element: StructuralElement): StructuralElement => ({
      type: 'table',
      tableRows: [{ cells: [{ content: [element] }] }],
    });
    expect(result).toEqual({
      ...identity,
      tabs: [
        {
          tabId: 'a',
          title: 'First',
          documentTab: { content: [paragraph(1, 'A')] },
          childTabs: [
            {
              tabId: 'c',
              title: 'Child',
              childTabs: [],
              documentTab: {
                content: [
                  paragraph(1, 'C'),
                  nested(
                    nested({
                      ...paragraph(9, '😀\uFFFC\uFFFC'),
                      textRuns: [{ startIndex: 9, endIndex: 11, content: '😀' }],
                    }),
                  ),
                ],
                headers: { h: { content: [paragraph(0, 'H')] } },
                footers: { f: { content: [paragraph(0, 'F')] } },
                footnotes: { n: { content: [paragraph(0, 'N')] } },
              },
            },
            { tabId: 'empty' },
          ],
        },
        { tabId: 'b', title: 'Second', documentTab: { content: [paragraph(1, 'B')] } },
      ],
    });
  });

  it.each([
    ['DEFAULT_FOR_CURRENT_ACCESS', 'Default'],
    ['SUGGESTIONS_INLINE', 'Old Revised'],
    ['PREVIEW_SUGGESTIONS_ACCEPTED', 'Revised'],
    ['PREVIEW_WITHOUT_SUGGESTIONS', 'Old'],
  ])('requests and projects the %s view', async (suggestionsViewMode, text) => {
    const captured: Captured = {};
    const params = { documentId: 'D1', suggestionsViewMode };
    const paragraph = { elements: [{ textRun: { content: text } }] };
    const range = { startIndex: 1, endIndex: 1 + text.length };
    const docs = fakeDocs(captured, {
      documentId: 'D1',
      body: { content: [{ ...range, paragraph }] },
    });

    const result = await handler(docs, schema.input.parse(params));

    expect(captured.params).toStrictEqual(params);
    expect(schema.output.parse(result).content).toEqual([
      { ...range, type: 'paragraph', text, textRuns: [{ ...range, content: text }] },
    ]);
  });

  it('rejects an unknown suggestions view before dispatch', () => {
    const captured: Captured = {};
    const docs = fakeDocs(captured, {});
    const params = { documentId: 'D1', suggestionsViewMode: 'UNKNOWN' };
    expect(() => handler(docs, schema.input.parse(params))).toThrow();
    expect(captured.params).toBeUndefined();
  });

  it('survives a bare document', async () => {
    const captured: Captured = {};
    const result = await handler(fakeDocs(captured, {}), { documentId: 'D2' });
    expect(result).toEqual({ documentId: '' });
    expect(() => schema.output.parse(result)).not.toThrow();
  });
});

it('reads definitions and suggested changes alongside indexed tab content', async () => {
  const captured: Captured = {};
  const params = {
    documentId: 'D1',
    includeTabsContent: true,
    suggestionsViewMode: 'SUGGESTIONS_INLINE',
  };
  const dropdownDefinitions = {
    'kix.status': {
      dropdownDefinitionId: 'kix.status',
      dropdownDefinitionProperties: {
        title: 'Status',
        options: [
          {
            optionId: 'dropdownItem.open',
            displayValue: 'Open',
            textStyle: { backgroundColor: { color: { rgbColor: { red: 1 } } } },
          },
          { optionId: 'dropdownItem.done', displayValue: 'Done' },
        ],
      },
      suggestedInsertionId: 'insert',
      suggestedDeletionId: 'delete',
      suggestedDropdownDefinitionPropertiesChanges: {
        s1: {
          dropdownDefinitionProperties: { title: 'Stage' },
          dropdownDefinitionPropertiesSuggestionState: {
            titleSuggested: true,
            optionsSuggested: false,
          },
        },
      },
    },
  };
  const block = {
    startIndex: 1,
    endIndex: 2,
    paragraph: { elements: [{ textRun: { content: 'A' } }] },
  };
  const docs = fakeDocs(captured, {
    documentId: 'D1',
    tabs: [
      {
        documentTab: {
          dropdownDefinitions,
          body: { content: [block] },
          headers: { h: { content: [block] } },
        },
      },
      { documentTab: { body: { content: [] } } },
    ],
  });
  const result = schema.output.parse(await handler(docs, schema.input.parse(params)));
  expect(captured.params).toStrictEqual(params);
  const content: StructuralElement[] = [
    {
      startIndex: 1,
      endIndex: 2,
      type: 'paragraph',
      text: 'A',
      textRuns: [{ startIndex: 1, endIndex: 2, content: 'A' }],
    },
  ];
  expect(result.tabs?.[0]?.documentTab).toEqual({
    dropdownDefinitions,
    content,
    headers: { h: { content } },
  });
  expect(result.tabs?.[1]?.documentTab).not.toHaveProperty('dropdownDefinitions');
});

it('reads legacy styles without merging runs or shifting UTF-16 offsets', async () => {
  const captured: Captured = {};
  const params = { documentId: 'D1' };
  const paragraphStyle = {
    namedStyleType: 'HEADING_1',
    alignment: 'CENTER',
    headingId: 'h1',
  } as const;
  const docs = fakeDocs(captured, {
    ...params,
    documentStyle: { marginTop: { magnitude: 0, unit: 'PT' }, defaultHeaderId: 'h' },
    namedStyles: {
      styles: [
        {
          namedStyleType: 'HEADING_1',
          paragraphStyle: { keepWithNext: true },
          textStyle: { fontSize: { magnitude: 18, unit: 'PT' } },
        },
      ],
    },
    body: {
      content: [
        {
          startIndex: 1,
          endIndex: 7,
          paragraph: {
            paragraphStyle,
            elements: [
              {
                startIndex: 1,
                endIndex: 3,
                textRun: { content: '😀', textStyle: { bold: true, italic: null } },
              },
              {
                startIndex: 3,
                endIndex: 4,
                textRun: {
                  content: 'A',
                  textStyle: { bold: false, italic: true, baselineOffset: 'UNKNOWN' },
                },
              },
              { startIndex: 4, endIndex: 6, inlineObjectElement: {} },
              { startIndex: 6, endIndex: 7, textRun: { content: '\n' } },
            ],
          },
        },
      ],
    },
  });
  const result = schema.output.parse(await handler(docs, params));
  expect(captured.params).toStrictEqual(params);
  expect(result.documentStyle).toEqual({ marginTop: 0, defaultHeaderId: 'h' });
  expect(result.namedStyles?.styles).toEqual([
    {
      namedStyleType: 'HEADING_1',
      paragraphStyle: { keepWithNext: true },
      textStyle: { fontSize: 18 },
    },
  ]);
  expect(result.content).toEqual([
    {
      type: 'paragraph',
      startIndex: 1,
      endIndex: 7,
      text: '😀A\uFFFC\uFFFC\n',
      paragraphStyle,
      textRuns: [
        { startIndex: 1, endIndex: 3, content: '😀', textStyle: { bold: true } },
        { startIndex: 3, endIndex: 4, content: 'A', textStyle: { bold: false, italic: true } },
        { startIndex: 6, endIndex: 7, content: '\n' },
      ],
    },
  ]);
});

it('keeps child styles local to the tab, nested cell, and header', async () => {
  const captured: Captured = {};
  const params = { documentId: 'D1', includeTabsContent: true };
  const block = (startIndex: number, bold: boolean) => ({
    startIndex,
    endIndex: startIndex + 1,
    paragraph: {
      paragraphStyle: { indentFirstLine: { magnitude: -4, unit: 'PT' } },
      elements: [
        { startIndex, endIndex: startIndex + 1, textRun: { content: 'X', textStyle: { bold } } },
      ],
    },
  });
  const table = (element: docs_v1.Schema$StructuralElement): docs_v1.Schema$StructuralElement => ({
    table: { tableRows: [{ tableCells: [{ content: [element] }] }] },
  });
  const namedStyles = {
    styles: [{ namedStyleType: 'TITLE' as const, textStyle: { underline: true } }],
  };
  const docs = fakeDocs(captured, {
    documentId: 'D1',
    tabs: [
      {
        documentTab: { documentStyle: { pageNumberStart: 1 } },
        childTabs: [
          {
            documentTab: {
              documentStyle: { pageNumberStart: 3 },
              namedStyles,
              body: { content: [table(table(block(9, true)))] },
              headers: { h: { content: [block(0, false)] } },
            },
          },
        ],
      },
    ],
  });
  const result = schema.output.parse(await handler(docs, params));
  expect(captured.params).toStrictEqual(params);
  expect(result.documentStyle).toBeUndefined();
  const parent = result.tabs?.[0];
  expect(parent?.documentTab).toEqual({ documentStyle: { pageNumberStart: 1 } });
  const child = parent?.childTabs?.[0]?.documentTab;
  expect(child?.documentStyle).toEqual({ pageNumberStart: 3 });
  expect(child?.namedStyles).toEqual(namedStyles);
  const cell = (element?: StructuralElement) => element?.tableRows?.[0]?.cells[0]?.content[0];
  const expected = (startIndex: number, bold: boolean): StructuralElement => ({
    type: 'paragraph',
    startIndex,
    endIndex: startIndex + 1,
    text: 'X',
    paragraphStyle: { indentFirstLine: -4 },
    textRuns: [{ startIndex, endIndex: startIndex + 1, content: 'X', textStyle: { bold } }],
  });
  expect(cell(cell(child?.content?.[0]))).toEqual(expected(9, true));
  expect(child?.headers?.['h']?.content[0]).toEqual(expected(0, false));
});

it('resolves inline spans and paragraph anchors in the first tab and a nested tab cell', async () => {
  const paragraph: docs_v1.Schema$StructuralElement = {
    startIndex: 9,
    endIndex: 15,
    paragraph: {
      positionedObjectIds: ['p', 'missing'],
      elements: [
        { textRun: { content: '😀' } },
        { startIndex: 11, endIndex: 13, inlineObjectElement: { inlineObjectId: 'i' } },
        { textRun: { content: 'x\n' } },
      ],
    },
  };
  const objects = {
    inlineObjects: {
      i: {
        objectId: 'i',
        inlineObjectProperties: {
          embeddedObject: {
            title: 'Photo',
            description: null,
            size: { width: { magnitude: 72, unit: 'PT' } },
            imageProperties: { sourceUri: 'https://example.org/photo', brightness: 0 },
          },
        },
      },
    },
    positionedObjects: {
      p: {
        objectId: 'p',
        positionedObjectProperties: {
          embeddedObject: { title: 'Drawing', embeddedDrawingProperties: {} },
          positioning: {
            layout: 'WRAP_TEXT',
            leftOffset: { magnitude: -4 },
            topOffset: { magnitude: 0 },
          },
        },
      },
    },
  };
  const cell = { content: [paragraph] };
  const child = {
    ...objects,
    body: { content: [{ table: { tableRows: [{ tableCells: [cell] }] } }] },
  };
  for (const tabbed of [false, true]) {
    const captured: Captured = {};
    const data = tabbed
      ? {
          tabs: [
            {
              documentTab: { inlineObjects: { i: { objectId: 'i' } } },
              childTabs: [{ documentTab: child }],
            },
          ],
        }
      : { ...objects, body: { content: [paragraph] } };
    const args = tabbed ? { documentId: 'D', includeTabsContent: true } : { documentId: 'D' };
    const doc = schema.output.parse(
      await handler(fakeDocs(captured, { documentId: 'D', ...data }), args),
    );
    expect(captured.params).toEqual(args);
    if (tabbed) {
      expect(doc.inlineObjects).toBeUndefined();
      expect(doc.positionedObjects).toBeUndefined();
      expect(doc.tabs?.[0]?.documentTab?.inlineObjects).toEqual({ i: { objectId: 'i' } });
    }
    const view = tabbed ? doc.tabs?.[0]?.childTabs?.[0]?.documentTab : doc;
    const block = view?.content?.[0];
    const result = tabbed ? block?.tableRows?.[0]?.cells[0]?.content[0] : block;
    expect(result?.text).toBe('😀\uFFFC\uFFFCx\n');
    expect(result?.textRuns?.[1]).toEqual({ startIndex: 13, endIndex: 15, content: 'x\n' });
    expect(result?.inlineObjectElements).toEqual([
      { inlineObjectId: 'i', startIndex: 11, endIndex: 13 },
    ]);
    expect(result?.positionedObjectIds).toEqual(['p', 'missing']);
    expect(view?.inlineObjects?.['i']).toEqual({
      objectId: 'i',
      inlineObjectProperties: {
        embeddedObject: {
          title: 'Photo',
          size: { width: 72 },
          imageProperties: { sourceUri: 'https://example.org/photo', brightness: 0 },
        },
      },
    });
    expect(view?.positionedObjects).toEqual({
      p: {
        objectId: 'p',
        positionedObjectProperties: {
          embeddedObject: { title: 'Drawing', embeddedDrawingProperties: {} },
          positioning: { layout: 'WRAP_TEXT', leftOffset: -4, topOffset: 0 },
        },
      },
    });
  }
});
