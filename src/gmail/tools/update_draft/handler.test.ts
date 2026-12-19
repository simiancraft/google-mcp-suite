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
    'attachments',
  ]);
  expect(schema.input.parse(target)).toEqual(target);
  for (const input of [
    {},
    { draftId: 1 },
    { ...target, attachments: 'file' },
    { ...target, threadId: 'T' },
  ]) {
    expect(schema.input.safeParse(input).success).toBe(false);
  }
  const content = 'YQ==';
  expect(schema.input.parse({ ...target, attachments: [{ content }] }).attachments).toEqual([
    { content, mimeType: 'application/octet-stream', inline: false },
  ]);
  for (const file of [
    {},
    { content, id: 'X' },
    { content, mimeType: 'invalid' },
    { content, inline: 1 },
    { content, filename: 1 },
  ]) {
    expect(schema.input.safeParse({ ...target, attachments: [file] }).success).toBe(false);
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
      messages: {
        attachments: {
          get: async (params: { userId: string; messageId: string; id: string }) => {
            expect(params.userId).toBe('me');
            calls.push(`read ${params.messageId} ${params.id}`);
            return { data: { data: Buffer.from(`stored ${params.id}`).toString('base64url') } };
          },
        },
      },
      drafts: {
        get: async (params: unknown) => {
          expect(params).toEqual({ userId: 'me', id: 'D', format: 'full' });
          calls.push('get');
          const refreshed = calls.includes('put');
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
    raw: () => mime,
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
    'Bcc: <c@example.com>',
    'Subject: =?utf-8?B?b2xk?=',
    'In-Reply-To: <p@example.com>',
    'References: <r@example.com> <p@example.com>',
    drive,
    '<p>old</p>',
  ])
    expect(mime).toContain(field);
  expect(mime.match(/^Cc: .*$/gm)).toEqual(['Cc: <new@example.com>']);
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

const storedBody = (mimeType: string, attachmentId: string) => ({
  mimeType,
  filename: '',
  body: { attachmentId, size: 1_060_393 },
});

it('keeps bodies Gmail stores behind attachmentId when both body fields are omitted', async () => {
  const f = fixture([
    ...original.slice(0, 1),
    storedBody('text/plain', 'P'),
    storedBody('text/html', 'H'),
  ]);
  await handler(f.gmail, target);
  expect(f.calls).toEqual(['get', 'read M1 P', 'read M1 H', 'put', 'get']);
  expect(f.decoded()).toMatch(
    /multipart\/alternative[\s\S]*text\/plain[\s\S]*stored P[\s\S]*text\/html[\s\S]*stored H/,
  );
  expect(f.decoded()).not.toContain('private file');
});

it('keeps a stored body that follows text with an attachment disposition', async () => {
  const disposed = {
    ...part('text/plain', 'disposed file'),
    filename: '',
    headers: [{ name: 'Content-Disposition', value: 'attachment' }],
  };
  const f = fixture([disposed, storedBody('text/plain', 'P')]);
  await handler(f.gmail, { ...target, subject: 'new subject' });
  expect(f.calls).toEqual(['get', 'read M1 P', 'put', 'get']);
  expect(f.raw()).toContain('Subject: =?utf-8?B?bmV3IHN1YmplY3Q=?=');
  expect(f.decoded()).toEndWith('\r\n\r\nstored P');
  expect(f.decoded()).not.toContain('disposed file');
  expect(f.decoded()).not.toContain('multipart/');
});

it('keeps a stored body that sits inside a part with an attachment disposition', async () => {
  const container = {
    mimeType: 'multipart/mixed',
    filename: '',
    headers: [{ name: 'Content-Disposition', value: 'attachment' }],
    body: { size: 0 },
    parts: [part('text/html', '<p>inner file</p>'), storedBody('text/plain', 'P')],
  };
  const f = fixture([container, ...original.slice(0, 1)]);
  await handler(f.gmail, { ...target, subject: 'new subject' });
  expect(f.calls).toEqual(['get', 'read M1 P', 'put', 'get']);
  const mime = f.decoded();
  for (const field of [
    'To: <a@example.com>',
    'Cc: <b@example.com>',
    'Bcc: <c@example.com>',
    'Subject: =?utf-8?B?bmV3IHN1YmplY3Q=?=',
    'Content-Type: text/plain; charset=UTF-8',
  ])
    expect(mime).toContain(field);
  expect(mime).toEndWith('\r\n\r\nstored P');
  for (const dropped of ['inner file', 'private file', 'secret.txt', 'multipart/', 'text/html'])
    expect(mime).not.toContain(dropped);
});

it('keeps a stored body beside a sibling that carries the disposition itself', async () => {
  const headers = [{ name: 'Content-Disposition', value: 'attachment' }];
  const container = {
    mimeType: 'multipart/mixed',
    filename: '',
    headers,
    body: { size: 0 },
    parts: [
      { ...part('text/plain', 'inner file'), filename: '', headers },
      storedBody('text/plain', 'P'),
    ],
  };
  const f = fixture([container]);
  await handler(f.gmail, { ...target, subject: 'new subject' });
  expect(f.calls).toEqual(['get', 'read M1 P', 'put', 'get']);
  const mime = f.decoded();
  for (const field of [
    'Subject: =?utf-8?B?bmV3IHN1YmplY3Q=?=',
    'Content-Type: text/plain; charset=UTF-8',
  ])
    expect(mime).toContain(field);
  expect(mime).toEndWith('\r\n\r\nstored P');
  for (const dropped of ['inner file', 'multipart/', 'text/html'])
    expect(mime).not.toContain(dropped);
});

it('keeps a stored body behind text in place inside a part with an attachment disposition', async () => {
  const container = {
    mimeType: 'multipart/mixed',
    filename: '',
    headers: [{ name: 'Content-Disposition', value: 'attachment' }],
    body: { size: 0 },
    parts: [{ ...part('text/plain', 'inline text'), filename: '' }, storedBody('text/plain', 'P')],
  };
  const f = fixture([container]);
  await handler(f.gmail, { ...target, subject: 'new subject' });
  expect(f.calls).toEqual(['get', 'read M1 P', 'put', 'get']);
  const mime = f.decoded();
  for (const field of [
    'Subject: =?utf-8?B?bmV3IHN1YmplY3Q=?=',
    'Content-Type: text/plain; charset=UTF-8',
  ])
    expect(mime).toContain(field);
  // The replacement carries the stored body, not an empty one.
  expect(mime).toEndWith('\r\n\r\nstored P');
  for (const dropped of ['inline text', 'multipart/', 'text/html'])
    expect(mime).not.toContain(dropped);
});

it('does not read a stored body that the update replaces', async () => {
  const f = fixture([storedBody('text/plain', 'P'), storedBody('text/html', 'H')]);
  await handler(f.gmail, { ...target, body: 'replacement' });
  expect(f.calls).toEqual(['get', 'put', 'get']);
  expect(f.decoded()).toEndWith('\r\n\r\nreplacement');
  expect(f.decoded()).not.toContain('stored');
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

it('clears files and stale images with an empty list while keeping Drive links', async () => {
  const f = fixture([...original.slice(0, 2), part('text/html', '<p>old</p><img src="cid:att0">')]);
  const result = await handler(f.gmail, { ...target, attachments: [] });
  expect(schema.output.parse(result).messageId).toBe('M2');
  const mime = f.decoded();
  expect(mime).toContain(drive);
  expect(mime).toContain('<p>old</p>');
  expect(mime).not.toMatch(/<img|Content-Disposition|secret.txt|private file/i);
});

it('replaces files and keeps only images referencing inline files by full list index', async () => {
  const f = fixture();
  const result = await handler(
    f.gmail,
    schema.input.parse({
      ...target,
      body: 'alternative',
      htmlBody:
        '<img src="cid:att0"><img src="cid:att1"><img src="cid:att2"><img src="https://example.com"><img alt="missing">',
      attachments: [
        { content: 'AP8=' },
        { filename: 'new.png', mimeType: 'image/png', inline: true, content: 'iVBORw==' },
      ],
    }),
  );
  expect(schema.output.parse(result)).toMatchObject({ id: 'D', messageId: 'M2' });
  const mime = f.decoded();
  expect(mime).toContain('alternative');
  expect(mime.match(/<img[^>]*>/g)).toEqual(['<img src="cid:att1">']);
  expect(mime).not.toContain('secret.txt');
  expect(mime.match(/^Content-ID: .*$/gm)).toEqual(['Content-ID: <att1>']);
  expect(mime.match(/^Content-Disposition:/gm)).toHaveLength(2);
  expect(mime).toContain('Content-Disposition: inline; filename="new.png"');
  expect(mime).toContain('Content-Disposition: attachment;');
  expect(mime).toContain('Content-Type: application/octet-stream');
  expect(mime).toContain('Content-Type: image/png');
  const data = f.raw().match(/^(?:AP8=|iVBORw==)$/gm) ?? [];
  expect(data.map((value) => Buffer.from(value, 'base64').toString('hex')).sort()).toEqual([
    '00ff',
    '89504e47',
  ]);
});

it('places a plain-only replacement inside the multipart message', async () => {
  const f = fixture();
  await handler(
    f.gmail,
    schema.input.parse({ ...target, body: 'plain', attachments: [{ content: 'YQ==' }] }),
  );
  expect(f.raw()).toContain('\r\n\r\nplain\r\n\r\n--');
  expect(f.raw()).not.toContain('text/html');
});

it('accepts 25 MiB decoded and rejects invalid base64 or one extra byte before PUT', async () => {
  const f = fixture();
  const content = Buffer.alloc(1024 * 1024).toString('base64');
  const attachments = Array(25).fill({ content });
  const update = (files: unknown[]) =>
    handler(f.gmail, schema.input.parse({ ...target, attachments: files }));
  expect(() => update([{ content: '!' }])).toThrow();
  await expect(update([...attachments, { content: 'YQ==' }])).rejects.toThrow('25 MiB');
  expect(f.calls).toEqual([]);
  await update(attachments);
  expect(f.calls).toEqual(['get', 'put', 'get']);
});
