import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { TOOL_FILE_FIELDS } from '../../lib/file.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = { params?: drive_v3.Params$Resource$Files$List };

function fakeDrive(captured: Captured, data: drive_v3.Schema$FileList): drive_v3.Drive {
  return {
    files: {
      list: async (params: drive_v3.Params$Resource$Files$List) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as drive_v3.Drive;
}

describe('search_files', () => {
  it('translates the documented query vocabulary into v3 q and projects the files', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDrive(captured, {
        files: [{ id: 'F1', name: 'Taxes 2026', webViewLink: 'https://drive.example/F1' }],
        nextPageToken: 'NEXT',
      }),
      { query: "title contains 'Taxes' and parentId = 'root'" },
    );
    expect(captured.params).toEqual({
      q: "(name contains 'Taxes' and 'root' in parents) and trashed = false",
      fields: `nextPageToken,files(${TOOL_FILE_FIELDS})`,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    expect(result.files).toEqual([
      { id: 'F1', title: 'Taxes 2026', viewUrl: 'https://drive.example/F1' },
    ]);
    expect(result.nextPageToken).toBe('NEXT');
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it('passes pagination through and serves an empty page as an empty list', async () => {
    const captured: Captured = {};
    const result = await handler(fakeDrive(captured, {}), {
      query: "owner = 'me'",
      pageSize: 5,
      pageToken: 'P2',
      excludeContentSnippets: true,
    });
    expect(captured.params).toMatchObject({
      q: "('me' in owners) and trashed = false",
      pageSize: 5,
      pageToken: 'P2',
    });
    expect(result).toEqual({ files: [] });
    expect(() => schema.output.parse(result)).not.toThrow();
  });

  it.each([
    ['modifiedTime', 'modifiedTime desc'],
    ['viewedByMeTime desc', 'viewedByMeTime desc'],
    ['modifiedTime asc', 'modifiedTime'],
    ['', undefined],
  ] as const)(
    'maps orderBy %s and preserves explicit trash selection',
    async (orderBy, expected) => {
      const captured: Captured = {};
      const args = schema.input.parse({ query: 'trashed = true', orderBy });
      await handler(fakeDrive(captured, {}), args);
      expect(captured.params?.q).toBe('trashed = true');
      expect(captured.params?.orderBy).toBe(expected);
    },
  );

  it('allows an omitted query and rejects invalid sort clauses', () => {
    expect(schema.input.parse({})).toEqual({});
    for (const orderBy of ['name', 'modifiedTime up', 'modifiedTime,viewedByMeTime']) {
      expect(schema.input.safeParse({ orderBy }).success).toBe(false);
    }
  });

  it('requests rich fields and keeps the default trash filter outside disjunctions', async () => {
    const captured: Captured = {};
    const result = await handler(
      fakeDrive(captured, { files: [{ id: '1', owners: [{ displayName: 'Alex' }] }] }),
      schema.input.parse({
        query: "title = 'trashed' or starred = true",
        includeRichMetadata: true,
        snippetVerbosity: 'BRIEF',
        includeExternalityState: true,
      }),
    );
    expect(captured.params?.q).toBe("(name = 'trashed' or starred = true) and trashed = false");
    expect(captured.params?.fields).toContain('owners(emailAddress,displayName)');
    expect(captured.params?.fields).toContain('lastModifyingUser(displayName,emailAddress)');
    expect(schema.output.parse(result).files).toEqual([{ id: '1', ownerName: 'Alex' }]);
  });
});
