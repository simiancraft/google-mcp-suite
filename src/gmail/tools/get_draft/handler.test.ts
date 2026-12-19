import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { get_draft } from './index.js';

const { handler, schema } = get_draft;
const formats = [
  'MESSAGE_FORMAT_UNSPECIFIED',
  'MINIMAL',
  'FULL_CONTENT',
  'METADATA_ONLY',
  'PLAIN_TEXT',
  'RAW',
] as const;

it('transcribes the get_draft contract', () => {
  expect(get_draft.source).toBe(
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/get_draft',
  );
  expect(get_draft.annotations).toEqual({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  });
  expect(Object.keys(schema.input.shape)).toEqual(['draftId', 'messageFormat']);
  expect(schema.input.shape.messageFormat.unwrap().options).toEqual([...formats]);
  expect(schema.input.parse({ draftId: 'D' })).toEqual({
    draftId: 'D',
    messageFormat: 'PLAIN_TEXT',
  });
  for (const input of [
    {},
    { draftId: 1 },
    { draftId: 'D', messageFormat: 'full' },
    { draftId: 'D', userId: 'other' },
  ]) {
    expect(schema.input.safeParse(input).success).toBe(false);
  }
  expect(Object.keys(schema.output.shape).sort()).toEqual([
    'bccRecipients',
    'ccRecipients',
    'date',
    'htmlBody',
    'id',
    'labelIds',
    'messageId',
    'plaintextBody',
    'raw',
    'sender',
    'snippet',
    'subject',
    'threadId',
    'toRecipients',
    'viewUrl',
  ]);
});

const encode = (text: string) => Buffer.from(text).toString('base64url');
const raw = 'Subject: Test\r\n\r\nBody';
const html = '<p>Body &amp; more&#33;</p>';
const htmlPart = { mimeType: 'text/html', body: { data: encode(html) } };
const payload = {
  mimeType: 'multipart/alternative',
  headers: Object.entries({
    From: 'Me <me@example.com>',
    To: 'A <a@example.com>',
    Cc: 'b@example.com',
    Bcc: 'c@example.com',
    Subject: 'Test',
    Date: 'Fri, 18 Dec 2026 09:00:00 -0600',
  }).map(([name, value]) => ({ name, value })),
  parts: [{ mimeType: 'text/plain', body: { data: encode('Body') } }, htmlPart],
};
const message = {
  id: 'M',
  threadId: 'T',
  labelIds: ['DRAFT'],
  snippet: 'Preview',
  raw: encode(raw),
  payload,
};
const ids = {
  id: 'D',
  messageId: 'M',
  threadId: 'T',
  viewUrl: 'https://mail.google.com/mail/#drafts?compose=M',
};
const metadata = {
  ...ids,
  sender: 'me@example.com',
  toRecipients: ['a@example.com'],
  ccRecipients: ['b@example.com'],
  bccRecipients: ['c@example.com'],
  date: '2026-12-18T15:00:00Z',
  labelIds: ['DRAFT'],
};
const minimal = { ...metadata, subject: 'Test', snippet: 'Preview' };
const plain = { ...minimal, plaintextBody: 'Body' };

async function read(
  data: gmail_v1.Schema$Draft,
  messageFormat: string | undefined,
  format: string,
) {
  const get = mock(async (_params: gmail_v1.Params$Resource$Users$Drafts$Get) => ({ data }));
  const gmail = { users: { drafts: { get } } } as unknown as gmail_v1.Gmail;
  const args = schema.input.parse(
    messageFormat ? { draftId: 'D', messageFormat } : { draftId: 'D' },
  );
  const result = await handler(gmail, args);
  const calls: typeof get.mock.calls = [[{ userId: 'me', id: 'D', format }]];
  if (format === 'raw' && data.message?.raw)
    calls.push([{ userId: 'me', id: 'D', format: 'full' }]);
  expect(get.mock.calls).toEqual(calls);
  expect(result).toStrictEqual(schema.output.parse(result));
  return schema.output.parse(result);
}

for (const [selector, format, expected] of [
  [undefined, 'full', plain],
  ['MESSAGE_FORMAT_UNSPECIFIED', 'full', plain],
  ['PLAIN_TEXT', 'full', plain],
  ['MINIMAL', 'metadata', minimal],
  ['METADATA_ONLY', 'metadata', metadata],
  ['FULL_CONTENT', 'full', { ...plain, htmlBody: html }],
  ['RAW', 'raw', { ...ids, raw }],
] as const) {
  it(`projects only the requested fields for ${selector ?? 'omission'}`, async () => {
    expect(await read({ id: 'D', message }, selector, format)).toStrictEqual(expected);
    expect(await read({ id: 'D' }, selector, format)).toStrictEqual({ id: 'D' });
  });
}

it('converts HTML to text when no text alternative exists', async () => {
  expect(await read({ id: 'D', message: { payload: htmlPart } }, undefined, 'full')).toStrictEqual({
    id: 'D',
    plaintextBody: 'Body & more!',
  });
});

it('rejects RAW for attachments, remote bodies, and non-body MIME parts', async () => {
  for (const part of [
    { ...htmlPart, filename: 'file.html' },
    { ...htmlPart, body: { attachmentId: 'A' } },
    { mimeType: 'text/calendar' },
    { mimeType: 'image/png' },
    { mimeType: 'multipart/mixed' },
  ]) {
    const data = {
      id: 'D',
      message: { ...message, payload: { ...payload, parts: [htmlPart, part] } },
    };
    await expect(read(data, 'RAW', 'raw')).rejects.toThrow('INVALID_ARGUMENT');
  }
});

it('uses the HTML body even when a text attachment has inline data', async () => {
  const htmlBody = '<p>Actual draft</p>';
  const parts = [
    { mimeType: 'text/html', body: { data: encode(htmlBody) } },
    {
      mimeType: 'text/plain',
      filename: 'notes.txt',
      headers: [{ name: 'Content-Disposition', value: 'attachment; filename="notes.txt"' }],
      body: { data: encode('Attachment only') },
    },
  ];
  const draft = { message: { payload: { mimeType: 'multipart/mixed', parts } } };
  for (const selector of [undefined, 'MESSAGE_FORMAT_UNSPECIFIED', 'PLAIN_TEXT']) {
    expect(await read(draft, selector, 'full')).toStrictEqual({
      id: 'D',
      plaintextBody: 'Actual draft',
    });
  }
  expect(await read(draft, 'FULL_CONTENT', 'full')).toStrictEqual({ id: 'D', htmlBody });
});

it('skips entire attached MIME subtrees when selecting bodies', async () => {
  const parts = [
    { ...payload, filename: 'attached.mime' },
    { ...payload, headers: [{ name: 'Content-Disposition', value: 'Attachment' }] },
    { ...payload, body: { attachmentId: 'A' } },
  ];
  const draft = { message: { payload: { mimeType: 'multipart/mixed', parts } } };
  expect(await read(draft, 'FULL_CONTENT', 'full')).toStrictEqual({ id: 'D' });
});

it('reads bodies Gmail stores behind attachmentId, never stored files', async () => {
  const stored = (mimeType: string, attachmentId: string) => ({
    mimeType,
    filename: '',
    body: { attachmentId, size: 1_060_393 },
  });
  const parts = [
    stored('text/plain', 'P'),
    stored('text/html', 'H'),
    { ...stored('text/plain', 'F'), filename: 'notes.txt' },
  ];
  const draft = { id: 'D', message: { id: 'M', payload: { mimeType: 'multipart/mixed', parts } } };
  const content: Record<string, string> = { P: 'Large text', H: '<p>Large HTML</p>' };
  const get = mock(async (_params: unknown) => ({ data: draft }));
  const stores = mock(async (params: { userId: string; messageId: string; id: string }) => ({
    data: { data: encode(content[params.id] ?? '') },
  }));
  const gmail = {
    users: { drafts: { get }, messages: { attachments: { get: stores } } },
  } as unknown as gmail_v1.Gmail;
  const read = async (messageFormat: string) =>
    schema.output.parse(await handler(gmail, schema.input.parse({ draftId: 'D', messageFormat })));

  const identity = { id: 'D', messageId: 'M', viewUrl: ids.viewUrl };
  expect(await read('FULL_CONTENT')).toStrictEqual({
    ...identity,
    plaintextBody: 'Large text',
    htmlBody: '<p>Large HTML</p>',
  });
  expect(await read('PLAIN_TEXT')).toStrictEqual({ ...identity, plaintextBody: 'Large text' });
  expect(stores.mock.calls).toEqual([
    [{ userId: 'me', messageId: 'M', id: 'P' }],
    [{ userId: 'me', messageId: 'M', id: 'H' }],
    [{ userId: 'me', messageId: 'M', id: 'P' }],
    [{ userId: 'me', messageId: 'M', id: 'H' }],
  ]);

  // The metadata views read no body, so they read no stored body either.
  await read('MINIMAL');
  expect(stores.mock.calls).toHaveLength(4);
});

it('reads a stored body inside a part with an attachment disposition', async () => {
  const container = {
    mimeType: 'multipart/mixed',
    filename: '',
    headers: [{ name: 'Content-Disposition', value: 'attachment' }],
    body: { size: 0 },
    parts: [
      { mimeType: 'text/html', body: { data: encode('<p>Attachment only</p>') } },
      { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY', size: 1_267_948 } },
      { mimeType: 'application/pdf', filename: 'file.pdf', body: { attachmentId: 'A' } },
    ],
  };
  const file = {
    mimeType: 'text/html',
    filename: 'notes.html',
    body: { data: encode('<p>Attachment only</p>') },
  };
  const parts = [container, file];
  const draft = { id: 'D', message: { id: 'M', payload: { mimeType: 'multipart/mixed', parts } } };
  const stores = mock(async (_params: { userId: string; messageId: string; id: string }) => ({
    data: { data: encode('REAL BODY') },
  }));
  const gmail = {
    users: {
      drafts: { get: async () => ({ data: draft }) },
      messages: { attachments: { get: stores } },
    },
  } as unknown as gmail_v1.Gmail;

  for (const messageFormat of ['FULL_CONTENT', 'PLAIN_TEXT']) {
    const result = await handler(gmail, schema.input.parse({ draftId: 'D', messageFormat }));
    expect(schema.output.parse(result)).toStrictEqual({
      id: 'D',
      messageId: 'M',
      viewUrl: ids.viewUrl,
      plaintextBody: 'REAL BODY',
    });
  }
  expect(stores.mock.calls).toEqual([
    [{ userId: 'me', messageId: 'M', id: 'BODY' }],
    [{ userId: 'me', messageId: 'M', id: 'BODY' }],
  ]);
});

it('reads a stored body beside a sibling that carries the disposition itself', async () => {
  const headers = [{ name: 'Content-Disposition', value: 'attachment' }];
  const container = {
    mimeType: 'multipart/mixed',
    filename: '',
    headers,
    body: { size: 0 },
    parts: [
      { mimeType: 'text/plain', filename: '', headers, body: { data: encode('INNER') } },
      { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY', size: 1_267_948 } },
    ],
  };
  const payload = { mimeType: 'multipart/mixed', parts: [container] };
  const stores = mock(async (_params: { userId: string; messageId: string; id: string }) => ({
    data: { data: encode('REAL BODY') },
  }));
  const gmail = {
    users: {
      drafts: { get: async () => ({ data: { id: 'D', message: { id: 'M', payload } } }) },
      messages: { attachments: { get: stores } },
    },
  } as unknown as gmail_v1.Gmail;

  for (const messageFormat of ['FULL_CONTENT', 'PLAIN_TEXT']) {
    const result = await handler(gmail, schema.input.parse({ draftId: 'D', messageFormat }));
    expect(schema.output.parse(result)).toStrictEqual({
      id: 'D',
      messageId: 'M',
      viewUrl: ids.viewUrl,
      plaintextBody: 'REAL BODY',
    });
  }
  expect(stores.mock.calls).toEqual([
    [{ userId: 'me', messageId: 'M', id: 'BODY' }],
    [{ userId: 'me', messageId: 'M', id: 'BODY' }],
  ]);
});

it('reads a stored body behind text in place inside a part with an attachment disposition', async () => {
  const container = {
    mimeType: 'multipart/mixed',
    filename: '',
    headers: [{ name: 'Content-Disposition', value: 'attachment' }],
    body: { size: 0 },
    parts: [
      { mimeType: 'text/plain', filename: '', body: { data: encode('INLINE') } },
      { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY', size: 1_268_425 } },
    ],
  };
  const payload = { mimeType: 'multipart/mixed', parts: [container] };
  const stores = mock(async (_params: { userId: string; messageId: string; id: string }) => ({
    data: { data: encode('REAL BODY') },
  }));
  const gmail = {
    users: {
      drafts: { get: async () => ({ data: { id: 'D', message: { id: 'M', payload } } }) },
      messages: { attachments: { get: stores } },
    },
  } as unknown as gmail_v1.Gmail;

  // The tool strips the text in place, so the stored part is the body in both views.
  for (const messageFormat of ['FULL_CONTENT', 'PLAIN_TEXT']) {
    const result = await handler(gmail, schema.input.parse({ draftId: 'D', messageFormat }));
    expect(schema.output.parse(result)).toStrictEqual({
      id: 'D',
      messageId: 'M',
      viewUrl: ids.viewUrl,
      plaintextBody: 'REAL BODY',
    });
  }
  expect(stores.mock.calls).toEqual([
    [{ userId: 'me', messageId: 'M', id: 'BODY' }],
    [{ userId: 'me', messageId: 'M', id: 'BODY' }],
  ]);
});

for (const [preceding, first] of [
  ['a text file with inline data', { filename: 'notes.txt' }],
  [
    'text with an attachment disposition',
    { filename: '', headers: [{ name: 'Content-Disposition', value: 'attachment' }] },
  ],
] as const) {
  it(`returns the stored body, not ${preceding} that precedes it`, async () => {
    const parts = [
      { mimeType: 'text/plain', ...first, body: { data: encode('FILE') } },
      { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY', size: 9 } },
    ];
    const payload = { mimeType: 'multipart/mixed', parts };
    const stores = mock(async (_params: { userId: string; messageId: string; id: string }) => ({
      data: { data: encode('REAL BODY') },
    }));
    const gmail = {
      users: {
        drafts: { get: async () => ({ data: { id: 'D', message: { id: 'M', payload } } }) },
        messages: { attachments: { get: stores } },
      },
    } as unknown as gmail_v1.Gmail;

    for (const messageFormat of ['FULL_CONTENT', 'PLAIN_TEXT']) {
      const result = await handler(gmail, schema.input.parse({ draftId: 'D', messageFormat }));
      expect(schema.output.parse(result)).toStrictEqual({
        id: 'D',
        messageId: 'M',
        viewUrl: ids.viewUrl,
        plaintextBody: 'REAL BODY',
      });
    }
    expect(stores.mock.calls).toEqual([
      [{ userId: 'me', messageId: 'M', id: 'BODY' }],
      [{ userId: 'me', messageId: 'M', id: 'BODY' }],
    ]);
  });
}
