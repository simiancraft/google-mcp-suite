import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import type { gmail_v1 } from '@googleapis/gmail';
import { MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { fakeCredentials } from '../../../lib/testing/fake-credentials.js';
import { MAX_STORED_MESSAGE_BYTES } from '../../lib/limits.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// Message file paths are checked against the config directory; point it at a
// throwaway one so the check never stats a real ~/.google-mcp.
let restoreCredentials: () => void;
beforeAll(() => {
  restoreCredentials = fakeCredentials('me');
});
afterAll(() => restoreCredentials());

function fakeGmail(
  data: object,
  captured: { params?: gmail_v1.Params$Resource$Users$Messages$Import },
): gmail_v1.Gmail {
  return {
    users: {
      messages: {
        import: async (params: gmail_v1.Params$Resource$Users$Messages$Import) => {
          captured.params = params;
          return { data };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('import_message', () => {
  it('passes exact account parameters and projects documented output', async () => {
    const captured: { params?: gmail_v1.Params$Resource$Users$Messages$Import } = {};
    const result = await handler(
      fakeGmail(
        {
          id: 'message-1',
          snippet: 'hello',
          raw: 'do-not-return',
          payload: { headers: [{ name: 'Subject', value: 'Imported' }] },
        },
        captured,
      ),
      schema.input.parse({
        raw: 'RnJvbTogbWVAZXhhbXBsZS5jb20NCg0KaGVsbG8',
        labelIds: ['INBOX'],
        internalDateSource: 'dateHeader',
        deleted: true,
        neverMarkSpam: true,
        processForCalendar: true,
      }),
    );
    expect(captured.params).toEqual({
      userId: 'me',
      internalDateSource: 'dateHeader',
      deleted: true,
      neverMarkSpam: true,
      processForCalendar: true,
      requestBody: { raw: 'RnJvbTogbWVAZXhhbXBsZS5jb20NCg0KaGVsbG8', labelIds: ['INBOX'] },
    });
    expect(JSON.parse(JSON.stringify(result))).toEqual({
      id: 'message-1',
      snippet: 'hello',
      subject: 'Imported',
      viewUrl: 'https://mail.google.com/mail/#all/message-1',
    });
    expect(() => schema.output.parse(result)).not.toThrow();
    expect(JSON.stringify(result)).not.toContain('write-only');
    expect(JSON.stringify(result)).not.toContain('input-only');
  });
  it('omits optional inputs and normalizes absent or null output fields', async () => {
    for (const data of [{}, { id: null, snippet: null, raw: null, payload: null }]) {
      const captured: { params?: gmail_v1.Params$Resource$Users$Messages$Import } = {};
      const result = await handler(
        fakeGmail(data, captured),
        schema.input.parse({ raw: 'RnJvbTogbWVAZXhhbXBsZS5jb20NCg0KaGVsbG8' }),
      );
      expect(captured.params).toEqual({
        userId: 'me',
        requestBody: { raw: 'RnJvbTogbWVAZXhhbXBsZS5jb20NCg0KaGVsbG8' },
      });
      expect(JSON.parse(JSON.stringify(result))).toEqual({
        id: '',
      });
      expect(() => schema.output.parse(result)).not.toThrow();
    }
  });
  it('enforces the decoded transfer cap before calling Gmail, allowing the boundary', async () => {
    const captured: { params?: gmail_v1.Params$Resource$Users$Messages$Import } = {};
    const gmail = fakeGmail({ id: 'message' }, captured);
    const raw = Buffer.alloc(MAX_DOWNLOAD_BYTES).toString('base64url');
    const result = await handler(gmail, { raw });
    expect(captured.params?.requestBody?.raw).toBe(raw);
    expect(() => schema.output.parse(result)).not.toThrow();
    delete captured.params;
    await expect(
      handler(gmail, { raw: Buffer.alloc(MAX_DOWNLOAD_BYTES + 1).toString('base64url') }),
    ).rejects.toThrow('decoded raw transfers at 26214400 bytes (25 MiB).');
    expect(captured.params).toBeUndefined();
  });
  it('requires one message source and an absolute file path', () => {
    for (const input of [{}, { raw: 'YQ', path: import.meta.path }, { path: 'mail.eml' }]) {
      expect(() => schema.input.parse(input)).toThrow();
    }
  });
  it('uploads RFC 822 bytes with labels and query flags and rejects oversized files locally', async () => {
    const dir = await mkdtemp(join(process.cwd(), 'gmail-import-'));
    const path = join(dir, 'message.eml');
    const captured: { params?: gmail_v1.Params$Resource$Users$Messages$Import } = {};
    const gmail = fakeGmail({ id: 'uploaded' }, captured);
    try {
      const header = Buffer.from('Subject: upload\r\n\r\n');
      await writeFile(path, header);
      const size = MAX_DOWNLOAD_BYTES + 1;
      await truncate(path, size);
      const flags = { deleted: false, neverMarkSpam: true, processForCalendar: false };
      const args = schema.input.parse({ path, labelIds: ['INBOX'], ...flags });
      const result = await handler(gmail, args);
      const body = captured.params?.media?.body;
      expect(captured.params).toEqual({
        userId: 'me',
        ...flags,
        requestBody: { labelIds: ['INBOX'] },
        media: { mimeType: 'message/rfc822', body },
      });
      const bytes = await buffer(body);
      expect(bytes.length).toBe(size);
      expect(bytes.subarray(0, header.length)).toEqual(header);
      expect(schema.output.parse(result).id).toBe('uploaded');
      delete captured.params;
      await truncate(path, 0);
      await expect(handler(gmail, args)).rejects.toThrow('nonempty regular message file');
      await expect(handler(gmail, { path: dir })).rejects.toThrow('nonempty regular message file');
      await truncate(path, MAX_STORED_MESSAGE_BYTES + 1);
      await expect(handler(gmail, args)).rejects.toThrow('157286400 bytes (150 MiB)');
      expect(captured.params).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('refuses a message file in the config directory or outside GOOGLE_MCP_FILES_DIR before calling Gmail', async () => {
    const captured: { params?: gmail_v1.Params$Resource$Users$Messages$Import } = {};
    const gmail = fakeGmail({ id: 'stored' }, captured);
    const token = join(process.env['GOOGLE_MCP_DIR'] ?? '', 'tokens', 'me.json');
    await expect(handler(gmail, { path: token })).rejects.toThrow(
      /is refused: file paths may not reach the suite's credentials/,
    );
    const allowed = await mkdtemp(join(process.cwd(), 'gmail-import-allowed-'));
    const elsewhere = await mkdtemp(join(process.cwd(), 'gmail-import-elsewhere-'));
    const message = 'Subject: confined\r\n\r\n';
    process.env['GOOGLE_MCP_FILES_DIR'] = allowed;
    try {
      await writeFile(join(elsewhere, 'message.eml'), message);
      await expect(handler(gmail, { path: join(elsewhere, 'message.eml') })).rejects.toThrow(
        /is refused: it is outside GOOGLE_MCP_FILES_DIR/,
      );
      expect(captured.params).toBeUndefined();
      await writeFile(join(allowed, 'message.eml'), message);
      await handler(gmail, { path: join(allowed, 'message.eml') });
      expect(captured.params?.media?.mimeType).toBe('message/rfc822');
    } finally {
      delete process.env['GOOGLE_MCP_FILES_DIR'];
      await rm(allowed, { recursive: true, force: true });
      await rm(elsewhere, { recursive: true, force: true });
    }
  });
  it('validates raw base64url, date sources, and optional false flags', async () => {
    for (const raw of ['', 'a', 'ab+c', 'ab/c', 'ab c', 'abcd===']) {
      expect(() => schema.input.parse({ raw })).toThrow();
    }
    for (const raw of ['YQ', 'YQ==', 'YWI', 'YWI=', 'YWJj', '-_8']) {
      expect(schema.input.parse({ raw }).raw).toBe(raw);
    }
    expect(() => schema.input.parse({ raw: 'YQ', internalDateSource: 'unspecified' })).toThrow();
    const captured: { params?: gmail_v1.Params$Resource$Users$Messages$Import } = {};
    const result = await handler(
      fakeGmail({}, captured),
      schema.input.parse({
        raw: 'YQ',
        internalDateSource: 'receivedTime',
        deleted: false,
        neverMarkSpam: false,
        processForCalendar: false,
      }),
    );
    expect(captured.params).toEqual({
      userId: 'me',
      internalDateSource: 'receivedTime',
      deleted: false,
      neverMarkSpam: false,
      processForCalendar: false,
      requestBody: { raw: 'YQ' },
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });
});
