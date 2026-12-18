import { describe, expect, it, mock } from 'bun:test';
import { strict as assert } from 'node:assert';
import type { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import type { drive_v3 } from '@googleapis/drive';
import { MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { MEDIA_DEFERRAL } from '../../lib/content.js';
import { upload_file_revision } from './index.js';

const { handler, schema } = upload_file_revision;
const base = { fileId: 'F', contentMimeType: 'text/plain' };

function stub(mimeType = 'text/plain') {
  const get = mock(async (..._args: unknown[]) => ({ data: { mimeType } }));
  const update = mock(
    async (
      _params: {
        fileId: string;
        supportsAllDrives: boolean;
        fields: string;
        media: { mimeType: string; body: Readable };
      },
      ..._options: unknown[]
    ) => ({
      data: { headRevisionId: 'R', capabilities: { canDownload: false } },
      headers: new Headers({ etag: '"new"' }),
    }),
  );
  const revision = mock(async (..._args: unknown[]) => ({
    data: {
      mimeType,
      modifiedTime: '2026-12-18T00:00:00Z',
      keepForever: false,
      lastModifyingUser: { displayName: 'A' },
    },
  }));
  const drive = {
    files: { get, update },
    revisions: { get: revision },
  } as unknown as drive_v3.Drive;
  return { get, update, revision, drive };
}

describe('upload_file_revision', () => {
  it('matches the GA source and hints', () => {
    expect(upload_file_revision.source).toBe(
      'https://developers.google.com/workspace/drive/api/reference/mcp/tools_list/upload_file_revision',
    );
    expect(upload_file_revision.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    });
  });

  it('requires a file, MIME type, and exactly one valid content field', () => {
    for (const input of [
      base,
      { ...base, textContent: '', base64Content: '' },
      { ...base, base64Content: '!' },
      { fileId: 'F', textContent: 'a' },
      { contentMimeType: 'text/plain', textContent: 'a' },
    ]) {
      expect(schema.input.safeParse(input).success).toBe(false);
    }
  });

  it('sends UTF-8 with the unaltered precondition and reads the returned head by ID', async () => {
    const { drive, get, update, revision } = stub();
    const textContent = 'café';
    const result = await handler(
      drive,
      schema.input.parse({ ...base, textContent, etag: '"old"' }),
    );
    expect(get.mock.calls).toEqual([
      [{ fileId: 'F', fields: 'mimeType', supportsAllDrives: true }],
    ]);
    const body = update.mock.calls[0]?.[0].media.body;
    assert(body);
    expect(update.mock.calls).toEqual([
      [
        {
          fileId: 'F',
          supportsAllDrives: true,
          fields: 'headRevisionId,capabilities(canDownload)',
          media: { mimeType: 'text/plain', body },
        },
        { headers: { 'If-Match': '"old"' } },
      ],
    ]);
    expect(await buffer(body)).toEqual(Buffer.from(textContent));
    expect(revision.mock.calls).toEqual([
      [
        {
          fileId: 'F',
          revisionId: 'R',
          fields: 'mimeType,modifiedTime,lastModifyingUser(displayName),keepForever',
        },
      ],
    ]);
    expect(schema.output.parse(result)).toEqual({
      id: 'R',
      mimeType: 'text/plain',
      modifiedTime: '2026-12-18T00:00:00Z',
      lastModifyingUserName: 'A',
      pinned: false,
      canDownload: false,
      fileEtag: '"new"',
    });
  });

  it('preserves binary and empty media without inventing an etag', async () => {
    for (const bytes of [
      Buffer.from([0, 255, 128]),
      Buffer.alloc(0),
      Buffer.alloc(MAX_DOWNLOAD_BYTES),
    ]) {
      const { drive, update } = stub('application/octet-stream');
      await handler(
        drive,
        schema.input.parse({
          ...base,
          contentMimeType: 'application/octet-stream',
          base64Content: bytes.toString('base64'),
        }),
      );
      const call = update.mock.calls[0];
      assert(call);
      expect(call).toHaveLength(1);
      expect(call[0].media).toMatchObject({ mimeType: 'application/octet-stream' });
      expect((await buffer(call[0].media.body)).equals(bytes)).toBe(true);
    }
  });

  it('checks decoded bytes before contacting Drive', async () => {
    const { drive, get } = stub();
    for (const content of [
      { textContent: `${'é'.repeat(MAX_DOWNLOAD_BYTES / 2)}a` },
      { base64Content: Buffer.alloc(MAX_DOWNLOAD_BYTES + 1).toString('base64') },
    ]) {
      await expect(handler(drive, { ...base, ...content })).rejects.toThrow(MEDIA_DEFERRAL);
    }
    expect(get).not.toHaveBeenCalled();
  });

  it('refuses Workspace files before writing', async () => {
    const { drive, update } = stub('application/vnd.google-apps.document');
    await expect(handler(drive, { ...base, textContent: 'a' })).rejects.toThrow('blob');
    expect(update).not.toHaveBeenCalled();
  });

  it('identifies a completed upload when its metadata read fails', async () => {
    const { drive, revision, update } = stub();
    revision.mockRejectedValueOnce(new Error('503'));
    await expect(handler(drive, { ...base, textContent: 'a' })).rejects.toThrow(
      'Uploaded revision R',
    );
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('propagates stale preconditions without retrying or reading a revision', async () => {
    const { drive, update, revision } = stub();
    update.mockRejectedValueOnce(new Error('412'));
    await expect(handler(drive, { ...base, textContent: 'a', etag: '"stale"' })).rejects.toThrow(
      '412',
    );
    expect(update).toHaveBeenCalledTimes(1);
    expect(revision).not.toHaveBeenCalled();
  });
});
