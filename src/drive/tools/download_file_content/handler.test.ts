import { describe, expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Captured = {
  getParams: drive_v3.Params$Resource$Files$Get[];
  revisions?: drive_v3.Params$Resource$Revisions$Get[];
  exportParams?: drive_v3.Params$Resource$Files$Export;
};

function fakeDrive(
  captured: Captured,
  meta: drive_v3.Schema$File,
  body: string,
  historical?: { meta: drive_v3.Schema$Revision; body: string },
): drive_v3.Drive {
  return {
    revisions: {
      get: async (params: drive_v3.Params$Resource$Revisions$Get) => {
        captured.revisions ??= [];
        captured.revisions.push(params);
        if (!historical) throw new Error('Unexpected revision request');
        return {
          data:
            params.alt === 'media'
              ? new TextEncoder().encode(historical.body).buffer
              : historical.meta,
        };
      },
    },
    files: {
      get: async (params: drive_v3.Params$Resource$Files$Get) => {
        captured.getParams.push(params);
        if (params.alt === 'media') {
          return { data: new TextEncoder().encode(body).buffer };
        }
        return { data: meta };
      },
      export: async (params: drive_v3.Params$Resource$Files$Export) => {
        captured.exportParams = params;
        return { data: new TextEncoder().encode(body).buffer };
      },
    },
  } as unknown as drive_v3.Drive;
}

describe('download_file_content', () => {
  it('refuses an oversized body even when the metadata carries no size', async () => {
    const captured: Captured = { getParams: [] };
    const oversized = 'x'.repeat(26 * 1024 * 1024);
    await expect(
      handler(fakeDrive(captured, { id: 'F1', mimeType: 'application/pdf' }, oversized), {
        fileId: 'F1',
      }),
    ).rejects.toThrow(
      'File content is 27262976 bytes; this server caps base64 downloads at 26214400 bytes ' +
        '(25 MiB). download_file saves a larger file to a local path.',
    );
  });

  it('returns distinct base64 content for the latest and selected versions of one blob', async () => {
    const captured: Captured = { getParams: [] };
    const drive = fakeDrive(
      captured,
      { id: 'F1', name: 'photo.png', mimeType: 'image/png', size: '4' },
      'PNG!',
      { meta: { mimeType: 'image/png', size: '3' }, body: 'old' },
    );
    const result = await handler(drive, { fileId: 'F1' });
    expect(captured.getParams[1]).toEqual({ fileId: 'F1', alt: 'media', supportsAllDrives: true });
    expect(result).toEqual({
      id: 'F1',
      title: 'photo.png',
      mimeType: 'image/png',
      content: Buffer.from('PNG!').toString('base64'),
    });
    expect(captured.revisions).toBeUndefined();
    const previous = await handler(drive, { fileId: 'F1', revisionId: 'R1' });
    expect(schema.output.parse(previous)).toEqual({
      ...schema.output.parse(result),
      content: Buffer.from('old').toString('base64'),
    });
  });

  it('selects revision bytes, MIME type, and size independently of the head', async () => {
    const captured: Captured = { getParams: [] };
    const drive = fakeDrive(
      captured,
      { name: 'notes', mimeType: 'text/html', size: '999999999' },
      'latest',
      {
        meta: { mimeType: 'text/plain', size: '3' },
        body: 'old',
      },
    );
    const args = schema.input.parse({ fileId: 'F1', revisionId: 'R1' });
    const result = await handler(drive, args);
    expect(captured.getParams).toEqual([
      { fileId: 'F1', fields: 'id,name,mimeType,size', supportsAllDrives: true },
    ]);
    expect(captured.revisions).toEqual([
      { fileId: 'F1', revisionId: 'R1', fields: 'mimeType,size' },
      { fileId: 'F1', revisionId: 'R1', alt: 'media' },
    ]);
    expect(schema.output.parse(result)).toEqual({
      id: 'F1',
      title: 'notes',
      mimeType: 'text/plain',
      content: Buffer.from('old').toString('base64'),
    });
  });

  it('checks both the revision size before transfer and the received bytes', async () => {
    const captured: Captured = { getParams: [] };
    const meta = { mimeType: 'text/plain', size: '1' };
    const args = { fileId: 'F1', revisionId: 'R1' };
    const oversized = { meta: { size: '999999999' }, body: '' };
    await expect(handler(fakeDrive(captured, meta, 'x', oversized), args)).rejects.toThrow(
      'download_file saves a larger file to a local path.',
    );
    expect(captured.revisions).toHaveLength(1);
    const unknown = { meta: {}, body: 'x'.repeat(26 * 1024 * 1024) };
    await expect(handler(fakeDrive(captured, meta, 'x', unknown), args)).rejects.toThrow(
      'download_file saves a larger file to a local path.',
    );
  });

  it('never substitutes the latest native export for a requested revision', async () => {
    const captured: Captured = { getParams: [] };
    const drive = fakeDrive(
      captured,
      { mimeType: 'application/vnd.google-apps.document' },
      'latest',
    );
    await expect(handler(drive, { fileId: 'F2', revisionId: 'R1' })).rejects.toThrow(/revision/);
    expect(captured.exportParams).toBeUndefined();
  });

  it('exports a native file to the requested format, defaulting to text', async () => {
    const captured: Captured = { getParams: [] };
    const meta = { id: 'F2', name: 'doc', mimeType: 'application/vnd.google-apps.document' };
    const result = await handler(fakeDrive(captured, meta, 'hello'), {
      fileId: 'F2',
      exportMimeType: 'application/pdf',
    });
    expect(captured.exportParams).toEqual({ fileId: 'F2', mimeType: 'application/pdf' });
    expect(result.mimeType).toBe('application/pdf');
    expect(result.content).toBe(Buffer.from('hello').toString('base64'));

    const defaulted = await handler(fakeDrive({ getParams: [] }, meta, 'hello'), { fileId: 'F2' });
    expect(defaulted.mimeType).toBe('text/plain');
  });

  it('refuses blobs over the 25 MiB base64 boundary, naming download_file', async () => {
    const captured: Captured = { getParams: [] };
    await expect(
      handler(fakeDrive(captured, { id: 'F3', mimeType: 'video/mp4', size: '999999999' }, ''), {
        fileId: 'F3',
      }),
    ).rejects.toThrow(
      'File is 999999999 bytes; this server caps base64 downloads at 26214400 bytes (25 MiB). ' +
        'download_file saves a larger file to a local path.',
    );
    expect(captured.getParams).toHaveLength(1);
  });
});
