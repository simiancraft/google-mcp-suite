import { expect, it } from 'bun:test';
import { text } from 'node:stream/consumers';
import type { gmail_v1 } from '@googleapis/gmail';
import { update_draft } from './index.js';

const { schema, handler } = update_draft;
const target = { draftId: 'D' };

it('matches the staged update_draft contract with no compose defaults', () => {
  expect(update_draft.source).toBe(
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/update_draft',
  );
  expect(update_draft.annotations).toEqual({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  });
  expect(Object.keys(schema.input.shape)).toEqual([
    'draftId',
    'to',
    'cc',
    'bcc',
    'subject',
    'body',
    'htmlBody',
  ]);
  expect(schema.input.parse(target)).toEqual(target);
  for (const input of [
    {},
    { draftId: 1 },
    { ...target, attachments: [] },
    { ...target, threadId: 'T' },
  ]) {
    expect(schema.input.safeParse(input).success).toBe(false);
  }
  for (const key of ['to', 'cc', 'bcc']) {
    expect(schema.input.safeParse({ ...target, [key]: ['Name <a@example.com>'] }).success).toBe(
      false,
    );
  }
  expect(Object.keys(schema.output.shape).sort()).toEqual(
    [
      'id',
      'subject',
      'threadId',
      'toRecipients',
      'ccRecipients',
      'bccRecipients',
      'plaintextBody',
      'date',
      'htmlBody',
      'messageId',
      'sender',
      'snippet',
      'labelIds',
      'raw',
      'viewUrl',
    ].sort(),
  );
});

const drive = 'https://drive.google.com/file/d/active/view';
function part(mimeType: string, body: string) {
  return { mimeType, body: { data: Buffer.from(body).toString('base64url') } };
}
const original = [
  { ...part('text/plain', 'private file'), filename: 'secret.txt' },
  part('text/plain', drive),
  part('text/html', '<p>old</p>'),
];

function fixture(parts: gmail_v1.Schema$MessagePart[] = original, fail = false) {
  const calls: string[] = [];
  let mime = '';
  const gmail = {
    users: {
      getProfile: async () => ({ data: { emailAddress: 'me@example.com' } }),
      drafts: {
        get: async (params: unknown) => {
          expect(params).toEqual({ userId: 'me', id: 'D', format: 'full' });
          calls.push('get');
          const refreshed = calls.length > 1;
          const headers = Object.entries({
            To: 'Alice <a@example.com>',
            Cc: 'b@example.com',
            Bcc: 'c@example.com',
            Subject: refreshed ? 'refreshed' : 'old',
            'In-Reply-To': '<p@example.com>',
            References: '<r@example.com> <p@example.com>',
            Date: 'Fri, 18 Dec 2026 10:00:00 -0600',
          }).map(([name, value]) => ({ name, value }));
          return {
            data: {
              id: 'D',
              message: {
                id: refreshed ? 'M2' : 'M1',
                threadId: 'T',
                payload: {
                  headers,
                  parts: refreshed ? [part('text/plain', 'fresh')] : parts,
                },
              },
            },
          };
        },
        update: async (params: gmail_v1.Params$Resource$Users$Drafts$Update, options: unknown) => {
          calls.push('put');
          expect(options).toEqual({ retry: false });
          expect(params).toEqual({
            userId: 'me',
            id: 'D',
            requestBody: { message: { threadId: 'T' } },
            media: { mimeType: 'message/rfc822', body: params.media?.body },
          });
          mime = await text(params.media?.body);
          if (fail) throw new Error('upload failed');
          return { data: { id: 'D' } };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
  return {
    gmail,
    calls,
    decoded: () => {
      const start = mime.indexOf('\r\n\r\n');
      return (
        mime.slice(0, start) +
        mime
          .slice(start)
          .replace(/=\r\n/g, '')
          .replace(/=([A-F0-9]{2})/g, (_, hex: string) =>
            String.fromCharCode(Number.parseInt(hex, 16)),
          )
      );
    },
  };
}

it('updates one list, preserves reply metadata and both bodies, and returns the refreshed GA Draft', async () => {
  const f = fixture();
  const result = await handler(f.gmail, {
    ...target,
    to: [],
    cc: ['new@example.com'],
    subject: '',
    body: '',
    htmlBody: '',
  });
  expect(f.calls).toEqual(['get', 'put', 'get']);
  const mime = f.decoded();
  for (const field of [
    'To: <a@example.com>',
    'Cc: <new@example.com>',
    'Bcc: <c@example.com>',
    'Subject: =?utf-8?B?b2xk?=',
    'In-Reply-To: <p@example.com>',
    'References: <r@example.com> <p@example.com>',
    drive,
    '<p>old</p>',
  ])
    expect(mime).toContain(field);
  expect(mime).not.toContain('b@example.com');
  expect(mime).not.toContain('private file');
  expect(mime).not.toContain('secret.txt');
  expect(schema.output.parse(result)).toMatchObject({
    id: 'D',
    messageId: 'M2',
    threadId: 'T',
    subject: 'refreshed',
    plaintextBody: 'fresh',
    toRecipients: ['a@example.com'],
    date: '2026-12-18T16:00:00Z',
  });
});

it('keeps a plain-only draft plain when all fields are omitted', async () => {
  const f = fixture(original.slice(0, 2));
  await handler(f.gmail, target);
  expect(f.decoded()).toEndWith(`\r\n\r\n${drive}`);
  expect(f.decoded()).not.toContain('text/html');
});

it('replaces with plain text alone and leaves quoted Drive links in history only', async () => {
  const f = fixture();
  const body = `new = text\r\n> ${drive}`;
  await handler(f.gmail, { ...target, body, htmlBody: '' });
  expect(f.decoded()).toContain('Content-Type: text/plain');
  expect(f.decoded().split('\r\n\r\n').slice(1)).toEqual([body]);
  expect(f.decoded()).not.toContain('text/html');
});

it('replaces with HTML alone, retaining active links and dropping stale ones', async () => {
  const f = fixture();
  const htmlBody = '<a href="https://drive.google.com/file/d/new/view">new</a>';
  await handler(f.gmail, { ...target, htmlBody });
  expect(f.decoded()).toEndWith(htmlBody);
  expect(f.decoded()).not.toContain('text/plain');
  expect(f.decoded()).not.toContain(drive);
});

it('uses supplied plain text as the alternative and replaces subject, to, and bcc', async () => {
  const f = fixture();
  await handler(f.gmail, {
    ...target,
    to: ['x@example.com'],
    cc: [],
    bcc: ['y@example.com'],
    subject: 'New',
    body: 'alternative',
    htmlBody: '<b>rich</b>',
  });
  const mime = f.decoded();
  expect(mime).toMatch(
    /multipart\/alternative[\s\S]*text\/plain[\s\S]*alternative[\s\S]*text\/html[\s\S]*<b>rich<\/b>/,
  );
  for (const field of [
    'To: <x@example.com>',
    'Cc: <b@example.com>',
    'Bcc: <y@example.com>',
    'Subject: =?utf-8?B?TmV3?=',
  ])
    expect(mime).toContain(field);
});

it('surfaces a failed upload after stream consumption without retry or refresh', async () => {
  const f = fixture(original, true);
  await expect(handler(f.gmail, { ...target, body: 'consumed' })).rejects.toThrow('upload failed');
  expect(f.decoded()).toEndWith('consumed');
  expect(f.calls).toEqual(['get', 'put']);
});
