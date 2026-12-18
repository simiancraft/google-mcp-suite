import { describe, expect, it, mock } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { handler } from './handler.js';
import { list_file_revisions } from './index.js';
import { schema } from './schema.js';

function stub(file: drive_v3.Schema$File, pages: drive_v3.Schema$RevisionList[], etag?: string) {
  const get = mock(async (_params: drive_v3.Params$Resource$Files$Get) => ({
    data: file,
    headers: { etag },
  }));
  const list = mock(async (_params: drive_v3.Params$Resource$Revisions$List) => ({
    data: pages.shift(),
  }));
  const drive = { files: { get }, revisions: { list } } as unknown as drive_v3.Drive;
  return { drive, get, list };
}

describe('list_file_revisions', () => {
  it('exposes the GA source, hints, and fileId-only contract', () => {
    expect(list_file_revisions.source).toBe(
      'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/list_file_revisions',
    );
    expect(list_file_revisions.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(schema.input.safeParse({}).success).toBe(false);
    expect(schema.input.safeParse({ fileId: 'F', pageToken: 'N' }).success).toBe(false);
    expect(schema.input.safeParse({ fileId: 'F', pageSize: 1 }).success).toBe(false);
  });

  it('finds the known head across pages and distinguishes pinned history', async () => {
    const { drive, get, list } = stub(
      { headRevisionId: 'R3', capabilities: { canDownload: true } },
      [
        {
          revisions: [
            { id: 'R1', keepForever: false },
            { id: 'R2', keepForever: true },
          ],
          nextPageToken: 'N',
        },
        { revisions: [], nextPageToken: 'M' },
        {
          revisions: [
            {
              id: 'R3',
              mimeType: 'image/png',
              modifiedTime: '2026-12-01T00:00:00Z',
              lastModifyingUser: { displayName: 'Lee' },
              keepForever: false,
            },
          ],
        },
      ],
      '"v3"',
    );
    const result = await handler(drive, schema.input.parse({ fileId: 'F' }));
    expect(get.mock.calls).toEqual([
      [
        {
          fileId: 'F',
          supportsAllDrives: true,
          fields: 'headRevisionId,capabilities(canDownload)',
        },
      ],
    ]);
    const fields =
      'nextPageToken,revisions(id,mimeType,modifiedTime,lastModifyingUser(displayName),keepForever,published,publishedLink,publishAuto,publishedOutsideDomain)';
    expect(list.mock.calls).toEqual([
      [{ fileId: 'F', fields }],
      [{ fileId: 'F', fields, pageToken: 'N' }],
      [{ fileId: 'F', fields, pageToken: 'M' }],
    ]);
    expect(schema.output.parse(result)).toEqual(result);
    expect(result).toEqual({
      revisions: [
        { id: 'R1', pinned: false, canDownload: false, fileEtag: '"v3"' },
        { id: 'R2', pinned: true, canDownload: true, fileEtag: '"v3"' },
        {
          id: 'R3',
          mimeType: 'image/png',
          modifiedTime: '2026-12-01T00:00:00Z',
          lastModifyingUserName: 'Lee',
          pinned: false,
          canDownload: true,
          fileEtag: '"v3"',
        },
      ],
    });
  });

  it('only includes publishing details for published revisions', async () => {
    const { drive } = stub({ capabilities: { canDownload: false } }, [
      {
        revisions: [
          { id: 'A', published: false, publishAuto: false },
          {
            id: 'B',
            published: true,
            publishedLink: 'https://example.org/doc',
            publishAuto: false,
            publishedOutsideDomain: true,
          },
        ],
      },
    ]);
    expect(schema.output.parse(await handler(drive, { fileId: 'F' }))).toEqual({
      revisions: [
        { id: 'A', canDownload: false },
        {
          id: 'B',
          canDownload: false,
          publishMetadata: {
            publishedUrl: 'https://example.org/doc',
            autoPublishEnabled: false,
            publishedOutsideDomain: true,
            publishedRevisionId: 'B',
          },
        },
      ],
    });
  });

  it('returns an empty list for missing revisions', async () => {
    const { drive } = stub({}, [{}]);
    expect(schema.output.parse(await handler(drive, { fileId: 'F' }))).toEqual({ revisions: [] });
  });
});
