import { describe, expect, it } from 'bun:test';
import { SOURCE_META_KEY } from '../../../lib/operation.js';
import { callOperation, toolDefinitions } from '../../../lib/server.js';
import type { DocsClient } from '../../operation.js';
import { service } from '../../service.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

const documentId = 'D1';
const document = {
  documentId,
  tabs: [
    {
      tabProperties: { tabId: 't.0' },
      documentTab: {
        body: { content: [{ paragraph: { elements: [{ textRun: { content: 'Hello' } }] } }] },
      },
    },
  ],
};
const comments = [
  { id: 'c1', content: 'First' },
  { id: 'c2', replies: [{ content: 'Reply' }] },
];

function fixture() {
  const calls: unknown[] = [];
  const client = {
    documents: {
      get: async (params: object) => {
        calls.push(params);
        return { data: document };
      },
    },
    comments: {
      list: async (params: { pageToken?: string }) => {
        calls.push(params);
        return {
          data: params.pageToken
            ? { comments: comments.slice(1) }
            : { comments: comments.slice(0, 1), nextPageToken: 'next' },
        };
      },
    },
  } as unknown as DocsClient;
  return { client, calls };
}

describe('read_doc', () => {
  for (const selection of [{}, { commentsIncluded: false }, { commentsIncluded: true }]) {
    it(`reads all tabs with ${JSON.stringify(selection)}`, async () => {
      const { client, calls } = fixture();
      const result = await handler(client, { documentId, ...selection });
      const list = { fileId: documentId, fields: 'nextPageToken,comments(*)' };
      expect(calls).toStrictEqual([
        { documentId, includeTabsContent: true },
        ...(selection.commentsIncluded ? [list, { ...list, pageToken: 'next' }] : []),
      ]);
      expect(schema.output.parse(result)).toStrictEqual({
        content: selection.commentsIncluded ? { ...document, comments } : document,
      });
    });
  }

  it('lists the MCP contract once and dispatches the two reads independently', async () => {
    const listed = toolDefinitions(service.operations).filter((t) => t.name === 'read_doc');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      inputSchema: {
        required: ['documentId'],
        additionalProperties: false,
        properties: { documentId: { type: 'string' }, commentsIncluded: { type: 'boolean' } },
      },
      outputSchema: { required: ['content'], properties: { content: { type: 'object' } } },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      _meta: {
        [SOURCE_META_KEY]:
          'https://developers.google.com/workspace/docs/api/reference/mcp/tools_list/read_doc',
      },
    });
    const { client, calls } = fixture();
    const read = await callOperation(service.operations, client, 'read_doc', { documentId });
    expect(read.structuredContent).toEqual({ content: document });
    const get = await callOperation(service.operations, client, 'get_document', { documentId });
    expect(get.structuredContent).toMatchObject({ documentId, tabs: [{ tabId: 't.0' }] });
    expect(calls).toStrictEqual([{ documentId, includeTabsContent: true }, { documentId }]);
  });
});
