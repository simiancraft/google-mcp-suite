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
        { startIndex: 1, endIndex: 14, type: 'paragraph', text: 'Hello world.\n' },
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
                content: [paragraph(1, 'C'), nested(nested(paragraph(9, '😀\uFFFC\uFFFC')))],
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
    expect(schema.output.parse(result).content).toEqual([{ ...range, type: 'paragraph', text }]);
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
    { startIndex: 1, endIndex: 2, type: 'paragraph', text: 'A' },
  ];
  expect(result.tabs?.[0]?.documentTab).toEqual({
    dropdownDefinitions,
    content,
    headers: { h: { content } },
  });
  expect(result.tabs?.[1]?.documentTab).not.toHaveProperty('dropdownDefinitions');
});
