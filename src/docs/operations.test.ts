import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { pinOperationSurface } from '../lib/testing/surface-pins.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';
import { tools } from './tools/registry.js';

describe('docs operations', () => {
  pinOperationSurface({
    moduleUrl: import.meta.url,
    capabilitiesTitle: 'Docs capabilities',
    instructions,
    groups: [
      { kind: 'MCP Tool', operations: tools },
      { kind: 'REST Method', operations: methods },
    ],
    toolSourcePrefix: 'https://developers.google.com/workspace/docs/api/reference/mcp/tools_list/',
    methodSourcePrefix: 'https://developers.google.com/workspace/docs/api/reference/rest/v1/',
    counts: { tools: 1, methods: 57 },
    readOnly: ['get_document', 'get_document_comments', 'get_document_suggestions', 'read_doc'],
    destructive: [
      'accept_suggestion',
      'reject_suggestion',
      'delete_suggestion',
      'delete_comment',
      'delete_comment_reply',
      'delete_dropdown_definition',
      'delete_tab',
      'delete_content_range',
      'delete_footer',
      'delete_header',
      'delete_named_range',
      'delete_paragraph_bullets',
      'delete_positioned_object',
      'delete_table_column',
      'delete_table_row',
      'merge_table_cells',
      'replace_all_text',
      'replace_image',
      'replace_named_range_content',
      'unmerge_table_cells',
    ],
    openWorld: ['insert_inline_image', 'read_doc', 'replace_image'],
    nonIdempotent: [
      'add_comment_reply',
      'add_document_tab',
      'create_document',
      'create_dropdown_definition',
      'create_footer',
      'create_footnote',
      'create_header',
      'create_named_range',
      'delete_content_range',
      'delete_table_column',
      'delete_table_row',
      'insert_comment',
      'insert_date',
      'insert_dropdown',
      'insert_inline_image',
      'insert_page_break',
      'insert_person',
      'insert_rich_link',
      'insert_section_break',
      'insert_table',
      'insert_table_column',
      'insert_table_row',
      'insert_text',
      'replace_all_text',
    ],
    openInputs: {
      'update_dropdown_definition_properties.properties.selectedOptionIdReplacements':
        'Maps arbitrary old option IDs to replacement IDs: a REST map with string values enforced, not a forwarded Struct.',
    },
  });
});

describe('suggestion decisions', () => {
  for (const name of ['accept_suggestion', 'reject_suggestion', 'delete_suggestion'] as const) {
    it(`${name} does not infer an outcome when Docs reports only a revision`, async () => {
      const { handler, schema } = methods[name];
      const docs = {
        documents: {
          batchUpdate: async () => ({ data: { writeControl: { requiredRevisionId: 'rev-2' } } }),
        },
      } as unknown as docs_v1.Docs;
      const input = schema.input.parse({ documentId: 'D1', suggestionId: 's1' });
      expect(schema.output.parse(await handler(docs, input))).toStrictEqual({
        documentId: 'D1',
        revisionId: 'rev-2',
      });
    });
  }
});

describe('curated write controls', () => {
  const range = { startIndex: 1, endIndex: 3 };
  const tableStartLocation = { index: 1 };
  const tableCellLocation = { tableStartLocation, rowIndex: 0, columnIndex: 0 };
  const tableRange = { tableCellLocation, rowSpan: 1, columnSpan: 2 };
  const uri = 'https://example.com/image.png';
  const edits = {
    accept_suggestion: { suggestionId: 's1' },
    reject_suggestion: { suggestionId: 's1' },
    delete_suggestion: { suggestionId: 's1' },
    delete_dropdown_definition: { dropdownDefinitionId: 'kix.ab' },
    update_dropdown_definition_properties: {
      dropdownDefinitionId: 'kix.ab',
      dropdownDefinitionProperties: { title: 'Status' },
    },
    create_dropdown_definition: {
      dropdownDefinition: {
        dropdownDefinitionProperties: { options: [{ displayValue: 'A' }, { displayValue: 'B' }] },
      },
    },
    add_document_tab: {},
    create_footer: { type: 'DEFAULT' },
    create_footnote: {},
    create_header: { type: 'DEFAULT' },
    create_named_range: { name: 'test', range },
    create_paragraph_bullets: { range, bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' },
    delete_content_range: { range },
    delete_footer: { footerId: 'f' },
    delete_header: { headerId: 'h' },
    delete_named_range: { namedRangeId: 'n' },
    delete_paragraph_bullets: { range },
    delete_positioned_object: { objectId: 'o' },
    delete_tab: { tabId: 't.1' },
    delete_table_column: { tableCellLocation },
    delete_table_row: { tableCellLocation },
    add_comment_reply: { commentId: 'c1', post: { content: 'Reply' } },
    update_comment_post: { commentId: 'c1', postId: 'p1', content: 'Edit' },
    delete_comment: { commentId: 'c1' },
    delete_comment_reply: { commentId: 'c1', postId: 'p1' },
    insert_comment: { content: 'Review', range },
    insert_dropdown: { dropdownDefinitionId: 'kix.ab' },
    update_dropdown_properties: {
      dropdownId: 'chip',
      dropdownProperties: { selectedOptionId: 'dropdownItem.ab' },
    },
    insert_date: { dateElementProperties: { timestamp: '2028-02-29T00:00:00Z' } },
    insert_inline_image: { uri },
    insert_page_break: {},
    insert_person: { email: 'person@example.com' },
    insert_rich_link: { uri },
    insert_section_break: { sectionType: 'NEXT_PAGE' },
    insert_table: { rows: 2, columns: 2 },
    insert_table_column: { tableCellLocation, insertRight: true },
    insert_table_row: { tableCellLocation, insertBelow: true },
    insert_text: { text: 'hi' },
    merge_table_cells: { tableRange },
    pin_table_header_rows: { tableStartLocation, pinnedHeaderRowsCount: 1 },
    replace_all_text: { containsText: { text: 'a' }, replaceText: 'b' },
    replace_image: { uri, imageObjectId: 'o' },
    replace_named_range_content: { namedRangeId: 'n', text: 'new' },
    unmerge_table_cells: { tableRange },
    update_document_style: { documentStyle: { marginTop: 20 } },
    update_document_tab_properties: { tabId: 't.1', tabProperties: { title: 'Notes' } },
    update_named_style: { namedStyleType: 'HEADING_1', textStyle: { bold: true } },
    update_paragraph_style: { range, paragraphStyle: { alignment: 'CENTER' } },
    update_section_style: { range, sectionStyle: { marginTop: 20 } },
    update_table_cell_style: { tableRange, tableCellStyle: { paddingTop: 2 } },
    update_table_column_properties: {
      tableStartLocation,
      columnIndices: [0],
      tableColumnProperties: { widthType: 'EVENLY_DISTRIBUTED' },
    },
    update_table_row_style: {
      tableStartLocation,
      rowIndices: [0],
      tableRowStyle: { tableHeader: true },
    },
    update_text_style: { range, textStyle: { bold: true } },
  } satisfies Record<
    Exclude<
      keyof typeof methods,
      'get_document' | 'get_document_comments' | 'get_document_suggestions' | 'create_document'
    >,
    object
  >;

  for (const name of Object.keys(edits) as (keyof typeof edits)[]) {
    it(`${name} forwards write controls beside requests`, async () => {
      const { schema, handler } = methods[name];
      const isCommentWrite = name.includes('comment');
      const input = { documentId: 'D1', ...edits[name] };
      const required = { requiredRevisionId: 'rev-1' };
      const target = { targetRevisionId: 'rev-1' };
      for (const writeControl of [
        {},
        { ...required, ...target },
        { requiredRevisionId: '' },
        { writeMode: 'INVALID' },
        { ...required, ...target, writeMode: 'SUGGEST' },
      ]) {
        expect(schema.input.safeParse({ ...input, writeControl }).success).toBe(false);
      }
      let requests: docs_v1.Schema$Request[] = [];
      for (const writeControl of [
        undefined,
        required,
        target,
        { writeMode: 'WRITE_MODE_UNSPECIFIED' },
        { writeMode: 'EDIT' },
        { writeMode: 'SUGGEST' },
        { ...required, writeMode: 'SUGGEST' },
        { ...target, writeMode: 'SUGGEST' },
      ]) {
        const args = schema.input.parse(writeControl ? { ...input, writeControl } : input);
        const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
        const docs = {
          documents: {
            batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
              calls.push(params);
              return {
                data: {
                  commentUpdateState: isCommentWrite ? 'ALL_SAVED' : 'NO_UPDATES_REQUESTED',
                  suggestionResponses: [{ createdSuggestionIds: ['s1'] }],
                  writeControl: { requiredRevisionId: 'rev-2' },
                },
              };
            },
          },
        } as unknown as docs_v1.Docs;
        const result = await handler(docs, args as never);
        const receipt = schema.output.parse(result);
        expect(receipt.revisionId).toBe('rev-2');
        expect(receipt.suggestionResponse).toEqual({ createdSuggestionIds: ['s1'] });
        if (isCommentWrite) {
          expect(receipt).toHaveProperty('commentUpdateState', 'ALL_SAVED');
        } else {
          expect(result).not.toHaveProperty('commentUpdateState');
        }
        expect(calls).toHaveLength(1);
        const body = calls[0]?.requestBody;
        expect(body?.requests).toHaveLength(1);
        if (!writeControl && body?.requests) requests = body.requests;
        expect(calls[0]).toStrictEqual({
          documentId: 'D1',
          requestBody: { requests, ...(writeControl && { writeControl }) },
        });
      }
    });
  }
});

it('manages a dropdown option set in one tab using the returned definition ID', async () => {
  const documentId = 'doc';
  const tabId = 't.2';
  const dropdownDefinitionId = 'kix.created_207';
  const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
  const docs = {
    documents: {
      batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
        calls.push(params);
        return {
          data: {
            replies:
              calls.length === 1
                ? [{ createDropdownDefinition: { dropdownDefinition: { dropdownDefinitionId } } }]
                : [{}],
            writeControl: { requiredRevisionId: `rev-${calls.length}` },
          },
        };
      },
    },
  } as unknown as docs_v1.Docs;
  const create = methods.create_dropdown_definition;
  const keep = {
    optionId: 'dropdownItem.done',
    displayValue: 'Done',
    textStyle: { foregroundColor: { color: { rgbColor: { green: 1 } } } },
  };
  const dropdownDefinition = {
    dropdownDefinitionProperties: {
      title: 'Status',
      options: [{ optionId: 'dropdownItem.open', displayValue: 'Open' }, keep],
    },
  };
  const created = create.schema.output.parse(
    await create.handler(
      docs,
      create.schema.input.parse({ documentId, tabId, dropdownDefinition }),
    ),
  );
  expect(created).toStrictEqual({ documentId, revisionId: 'rev-1', dropdownDefinitionId });
  const target = { tabId, dropdownDefinitionId: created.dropdownDefinitionId };
  const update = methods.update_dropdown_definition_properties;
  const changes = {
    dropdownDefinitionProperties: { options: [keep, { displayValue: 'Closed' }] },
    selectedOptionIdReplacements: { 'dropdownItem.open': 'dropdownItem.done' },
  };
  const updated = update.schema.output.parse(
    await update.handler(docs, update.schema.input.parse({ documentId, ...target, ...changes })),
  );
  expect(updated).toStrictEqual({ documentId, revisionId: 'rev-2' });
  const remove = methods.delete_dropdown_definition;
  const deleted = remove.schema.output.parse(
    await remove.handler(docs, remove.schema.input.parse({ documentId, ...target })),
  );
  expect(deleted).toStrictEqual({ documentId, revisionId: 'rev-3' });
  expect(calls).toStrictEqual([
    {
      documentId,
      requestBody: { requests: [{ createDropdownDefinition: { tabId, dropdownDefinition } }] },
    },
    {
      documentId,
      requestBody: {
        requests: [
          { updateDropdownDefinitionProperties: { ...target, ...changes, fields: 'options' } },
        ],
      },
    },
    { documentId, requestBody: { requests: [{ deleteDropdownDefinition: target }] } },
  ]);
});

it('inserts a chip from a created definition and updates the returned chip on the same tab', async () => {
  const documentId = 'doc';
  const tabId = 't.2';
  const dropdownDefinitionId = 'kix.created_208';
  const dropdownId = 'chip_208';
  const selectedOptionId = 'dropdownItem.done';
  const dropdownDefinition = {
    dropdownDefinitionProperties: {
      options: [
        { optionId: 'dropdownItem.open', displayValue: 'Open' },
        { optionId: selectedOptionId, displayValue: 'Done' },
      ],
    },
  };
  const dropdown = {
    dropdownId,
    dropdownProperties: { dropdownDefinitionId, selectedOptionId, displayValue: 'Done' },
  };
  const replies = [
    { createDropdownDefinition: { dropdownDefinition: { dropdownDefinitionId } } },
    { insertDropdown: { dropdown } },
    {},
  ];
  const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
  const docs = {
    documents: {
      batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
        const reply = replies[calls.length];
        calls.push(params);
        return {
          data: { replies: [reply], writeControl: { requiredRevisionId: `rev-${calls.length}` } },
        };
      },
    },
  } as unknown as docs_v1.Docs;
  const create = methods.create_dropdown_definition;
  const created = create.schema.output.parse(
    await create.handler(
      docs,
      create.schema.input.parse({ documentId, tabId, dropdownDefinition }),
    ),
  );
  const insert = methods.insert_dropdown;
  const inserted = insert.schema.output.parse(
    await insert.handler(
      docs,
      insert.schema.input.parse({
        documentId,
        tabId,
        index: 8,
        dropdownDefinitionId: created.dropdownDefinitionId,
        selectedOptionId,
      }),
    ),
  );
  expect(inserted).toEqual({ documentId, revisionId: 'rev-2', dropdown });
  const update = methods.update_dropdown_properties;
  const dropdownProperties = { selectedOptionId: 'dropdownItem.open' };
  const updated = update.schema.output.parse(
    await update.handler(
      docs,
      update.schema.input.parse({
        documentId,
        tabId,
        dropdownId: inserted.dropdown?.dropdownId,
        dropdownProperties,
      }),
    ),
  );
  expect(updated).toStrictEqual({ documentId, revisionId: 'rev-3' });
  expect(calls).toStrictEqual([
    {
      documentId,
      requestBody: { requests: [{ createDropdownDefinition: { tabId, dropdownDefinition } }] },
    },
    {
      documentId,
      requestBody: {
        requests: [
          {
            insertDropdown: {
              location: { tabId, index: 8 },
              dropdownDefinitionId,
              selectedOptionId,
            },
          },
        ],
      },
    },
    {
      documentId,
      requestBody: {
        requests: [
          {
            updateDropdownProperties: {
              tabId,
              dropdownId,
              dropdownProperties,
              fields: 'selectedOptionId',
            },
          },
        ],
      },
    },
  ]);
});
