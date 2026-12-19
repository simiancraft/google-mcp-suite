import { describe, expect, it } from 'bun:test';
import { StructuralElement } from '../entities/StructuralElement.js';
import { projectDocument, projectStructuralElement } from './document.js';

describe('projectStructuralElement', () => {
  it('flattens a paragraph to index-faithful text, placeholding non-text elements', () => {
    expect(
      projectStructuralElement({
        startIndex: 1,
        endIndex: 10,
        paragraph: {
          elements: [
            { startIndex: 1, endIndex: 5, textRun: { content: 'one ' } },
            { startIndex: 5, endIndex: 6, inlineObjectElement: {} },
            { startIndex: 6, endIndex: 10, textRun: { content: 'two\n' } },
          ],
        },
      }),
    ).toEqual({
      startIndex: 1,
      endIndex: 10,
      type: 'paragraph',
      text: 'one \uFFFCtwo\n',
      textRuns: [
        { startIndex: 1, endIndex: 5, content: 'one ' },
        { startIndex: 6, endIndex: 10, content: 'two\n' },
      ],
    });
  });

  it('keeps text length equal to the index span around placeholders', () => {
    const projected = projectStructuralElement({
      startIndex: 1,
      endIndex: 4,
      paragraph: {
        elements: [
          { startIndex: 1, endIndex: 3, footnoteReference: {} },
          { startIndex: 3, endIndex: 4, textRun: { content: '\n' } },
        ],
      },
    });
    expect(projected.text).toBe('\uFFFC\uFFFC\n');
    expect(projected.text?.length).toBe(3);
  });

  it('keeps indices and drops the rest for an unknown structural kind', () => {
    expect(projectStructuralElement({ startIndex: 5, endIndex: 9 })).toEqual({
      startIndex: 5,
      endIndex: 9,
    });
  });

  it('projects tables to dimensions and the other known kinds to bare types', () => {
    expect(projectStructuralElement({ table: { rows: 1, columns: null } })).toEqual({
      type: 'table',
      rows: 1,
    });
    expect(projectStructuralElement({ tableOfContents: {} })).toEqual({
      type: 'tableOfContents',
    });
  });

  it('projects the cell tree of a table, recursing into cell content', () => {
    const projected = projectStructuralElement({
      startIndex: 5,
      endIndex: 30,
      table: {
        rows: 1,
        columns: 2,
        tableRows: [
          {
            startIndex: 6,
            endIndex: 29,
            tableCells: [
              {
                startIndex: 7,
                endIndex: 12,
                content: [
                  {
                    startIndex: 8,
                    endIndex: 12,
                    paragraph: { elements: [{ textRun: { content: 'one\n' } }] },
                  },
                ],
              },
              {
                startIndex: 12,
                endIndex: 29,
                content: [{ startIndex: 13, endIndex: 29, table: { rows: 1, columns: 1 } }],
              },
            ],
          },
        ],
      },
    });
    expect(projected).toEqual({
      startIndex: 5,
      endIndex: 30,
      type: 'table',
      rows: 1,
      columns: 2,
      tableRows: [
        {
          startIndex: 6,
          endIndex: 29,
          cells: [
            {
              startIndex: 7,
              endIndex: 12,
              content: [
                {
                  startIndex: 8,
                  endIndex: 12,
                  type: 'paragraph',
                  text: 'one\n',
                  textRuns: [{ startIndex: 8, endIndex: 12, content: 'one\n' }],
                },
              ],
            },
            {
              startIndex: 12,
              endIndex: 29,
              // A nested table recurses through the same projector.
              content: [{ startIndex: 13, endIndex: 29, type: 'table', rows: 1, columns: 1 }],
            },
          ],
        },
      ],
    });
    expect(() => StructuralElement.parse(projected)).not.toThrow();
  });

  it('projects a row with no cells and a cell with no content to empty arrays', () => {
    expect(projectStructuralElement({ table: { rows: 1, columns: 0, tableRows: [{}] } })).toEqual({
      type: 'table',
      rows: 1,
      columns: 0,
      tableRows: [{ cells: [] }],
    });
  });
});

describe('projectDocument', () => {
  it('cleans nulls and survives a document with no body', () => {
    expect(projectDocument({ documentId: 'D1', title: null, revisionId: 'r' })).toEqual({
      documentId: 'D1',
      revisionId: 'r',
    });
    expect(projectDocument({})).toEqual({ documentId: '' });
  });

  it('projects headers, footers, and footnotes keyed by their segment id', () => {
    const projected = projectDocument({
      documentId: 'D2',
      headers: {
        'kix.h1': {
          headerId: 'kix.h1',
          content: [
            {
              startIndex: 0,
              endIndex: 12,
              paragraph: { elements: [{ textRun: { content: 'Page header\n' } }] },
            },
          ],
        },
      },
      footers: { 'kix.f1': { footerId: 'kix.f1', content: [] } },
      footnotes: {
        'kix.fn1': {
          footnoteId: 'kix.fn1',
          content: [
            {
              startIndex: 0,
              endIndex: 2,
              paragraph: { elements: [{ textRun: { content: ' \n' } }] },
            },
          ],
        },
      },
    });
    expect(projected.headers).toEqual({
      'kix.h1': {
        content: [
          {
            startIndex: 0,
            endIndex: 12,
            type: 'paragraph',
            text: 'Page header\n',
            textRuns: [{ startIndex: 0, endIndex: 12, content: 'Page header\n' }],
          },
        ],
      },
    });
    expect(projected.footers).toEqual({ 'kix.f1': { content: [] } });
    expect(projected.footnotes).toEqual({
      'kix.fn1': {
        content: [
          {
            startIndex: 0,
            endIndex: 2,
            type: 'paragraph',
            text: ' \n',
            textRuns: [{ startIndex: 0, endIndex: 2, content: ' \n' }],
          },
        ],
      },
    });
  });

  it('leaves the segment maps absent when the document has none (empty maps included)', () => {
    const projected = projectDocument({ documentId: 'D3', headers: {} });
    expect(projected.headers).toBeUndefined();
    expect(projected.footers).toBeUndefined();
    expect(projected.footnotes).toBeUndefined();
  });
});

it('keeps definitions without suggestions scoped to their child tab', () => {
  const result = projectDocument({
    tabs: [
      {
        childTabs: [
          {
            documentTab: {
              dropdownDefinitions: {
                'kix.child': {
                  dropdownDefinitionId: 'kix.child',
                  dropdownDefinitionProperties: {
                    title: null,
                    options: [
                      { displayValue: 'Yes', textStyle: { backgroundColor: {} } },
                      { displayValue: 'No' },
                    ],
                  },
                  suggestedDropdownDefinitionPropertiesChanges: null,
                },
              },
            },
          },
        ],
      },
    ],
  });
  expect(result.tabs?.[0]?.childTabs?.[0]?.documentTab?.dropdownDefinitions).toEqual({
    'kix.child': {
      dropdownDefinitionId: 'kix.child',
      dropdownDefinitionProperties: {
        options: [
          { displayValue: 'Yes', textStyle: { backgroundColor: {} } },
          { displayValue: 'No' },
        ],
      },
    },
  });
});

it('reads partial page layout, paragraph borders, tab stops, and linked text', () => {
  const textStyle = {
    weightedFontFamily: { fontFamily: 'Arial', weight: 500 },
    link: { heading: { id: 'h1', tabId: 't1' } },
    foregroundColor: { color: { rgbColor: { blue: 1 } } },
  };
  const projected = projectDocument({
    documentStyle: {
      documentFormat: { documentMode: 'PAGES' },
      pageSize: { width: { magnitude: 612, unit: 'PT' } },
    },
    body: {
      content: [
        {
          paragraph: {
            paragraphStyle: {
              borderTop: { width: { magnitude: 1, unit: 'PT' }, dashStyle: 'DOT' },
              tabStops: [{ alignment: 'END', offset: { magnitude: 72, unit: 'PT' } }],
            },
            elements: [{ startIndex: 1, endIndex: 5, textRun: { content: 'Link', textStyle } }],
          },
        },
      ],
    },
  });
  expect(projected.documentStyle).toEqual({
    documentFormat: { documentMode: 'PAGES' },
    pageSize: { width: 612 },
  });
  const block = StructuralElement.parse(projected.content?.[0]);
  expect(block.paragraphStyle).toEqual({
    borderTop: { width: 1, dashStyle: 'DOT' },
    tabStops: [{ alignment: 'END', offset: 72 }],
  });
  expect(block.textRuns?.[0]?.textStyle).toEqual(textStyle);
});

it('keeps unresolved references in a segment without object maps', () => {
  const doc = projectDocument({
    inlineObjects: null,
    headers: {
      h: {
        content: [
          {
            startIndex: 0,
            endIndex: 2,
            paragraph: {
              positionedObjectIds: ['p'],
              elements: [
                { textRun: { content: 'a' } },
                { endIndex: 2, inlineObjectElement: { inlineObjectId: 'i' } },
              ],
            },
          },
        ],
      },
    },
  });
  expect(doc.inlineObjects).toBeUndefined();
  expect(doc.positionedObjects).toBeUndefined();
  expect(StructuralElement.parse(doc.headers?.['h']?.content[0])).toMatchObject({
    text: 'a\uFFFC',
    positionedObjectIds: ['p'],
    inlineObjectElements: [{ inlineObjectId: 'i', startIndex: 1, endIndex: 2 }],
  });
});

it('preserves chart links, border dimensions, and crop offsets while dropping unknown enums', () => {
  const linkedContentReference = { sheetsChartReference: { spreadsheetId: 'sheet', chartId: 0 } };
  const imageProperties = { cropProperties: { offsetBottom: 0.2, angle: 0 } };
  const doc = projectDocument({
    positionedObjects: {
      chart: {
        positionedObjectProperties: {
          positioning: { layout: 'UNKNOWN', topOffset: { magnitude: 3 } },
          embeddedObject: {
            linkedContentReference,
            imageProperties,
            marginRight: { magnitude: 0 },
            embeddedObjectBorder: {
              width: { magnitude: 2 },
              dashStyle: 'DOT',
              propertyState: 'RENDERED',
              color: {},
            },
          },
        },
      },
    },
  });
  expect(doc.positionedObjects?.['chart']?.positionedObjectProperties).toEqual({
    positioning: { topOffset: 3 },
    embeddedObject: {
      linkedContentReference,
      imageProperties,
      marginRight: 0,
      embeddedObjectBorder: { width: 2, dashStyle: 'DOT', propertyState: 'RENDERED', color: {} },
    },
  });
});

it('keeps dropdown labels and suggested selections separate from indexed text', () => {
  const dropdown = {
    dropdownId: 'chip',
    dropdownProperties: {
      dropdownDefinitionId: 'kix.ab',
      selectedOptionId: 'dropdownItem.open',
      displayValue: 'In progress',
    },
    suggestedInsertionIds: ['insert'],
    suggestedDeletionIds: ['remove'],
    suggestedDropdownPropertiesChanges: {
      change: {
        dropdownProperties: { selectedOptionId: 'dropdownItem.done', displayValue: 'Done' },
        dropdownPropertiesSuggestionState: { selectedOptionIdSuggested: true },
      },
    },
  };
  const startIndex = 10;
  const endIndex = 18;
  const paragraph = StructuralElement.parse(
    projectStructuralElement({
      startIndex,
      endIndex,
      paragraph: {
        elements: [
          { startIndex, endIndex: 12, textRun: { content: '👌' } },
          { startIndex: 12, endIndex: 14, dropdown },
          { startIndex: 14, endIndex, textRun: { content: 'end\n' } },
        ],
      },
    }),
  );
  expect(paragraph.dropdowns).toEqual([{ ...dropdown, startIndex: 12, endIndex: 14 }]);
  expect(paragraph.text).toBe('👌\uFFFC\uFFFCend\n');
  expect(paragraph.text).toHaveLength(endIndex - startIndex);
  expect(paragraph.textRuns?.[1]?.startIndex).toBe(
    startIndex + (paragraph.text ?? '').indexOf('end'),
  );
});
