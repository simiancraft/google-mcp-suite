import { expect, it, mock } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import * as tools from './index.js';

const { schema, handler } = tools.get_message;
const formats = [
  'MESSAGE_FORMAT_UNSPECIFIED',
  'MINIMAL',
  'FULL_CONTENT',
  'METADATA_ONLY',
  'PLAIN_TEXT',
  'RAW',
] as const;

it('transcribes the GA get_message contract', () => {
  expect(Object.keys(tools)).toEqual(['get_message']);
  expect(tools.get_message.source).toBe(
    'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/get_message',
  );
  expect(tools.get_message.annotations).toEqual({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  });
  expect(Object.keys(schema.input.shape)).toEqual(['messageId', 'messageFormat']);
  expect(schema.input.shape.messageFormat.unwrap().options).toEqual([...formats]);
  expect(schema.input.parse({ messageId: 'M' })).toEqual({
    messageId: 'M',
    messageFormat: 'PLAIN_TEXT',
  });
  for (const input of [
    {},
    { messageId: 1 },
    { messageId: 'M', messageFormat: 'full' },
    { messageId: 'M', userId: 'me' },
  ]) {
    expect(schema.input.safeParse(input).success).toBe(false);
  }
  expect(Object.keys(schema.output.shape).sort()).toEqual(
    [
      'id',
      'snippet',
      'subject',
      'sender',
      'toRecipients',
      'ccRecipients',
      'date',
      'plaintextBody',
      'attachmentIds',
      'htmlBody',
      'bccRecipients',
      'attachments',
      'labelIds',
      'raw',
      'threadId',
      'historyId',
      'internalDate',
      'sizeEstimate',
      'viewUrl',
      'addressDisplayNames',
      'originalMessageId',
    ].sort(),
  );
});

const ids = {
  originalMessageId: 'original',
  threadId: 'T',
  historyId: 'H',
  internalDate: '123',
  sizeEstimate: 123,
};
const headers = [
  { name: 'From', value: 'Ada <a@example.org>' },
  { name: 'To', value: 'b@example.org' },
  { name: 'Cc', value: 'c@example.org' },
  { name: 'Bcc', value: 'd@example.org' },
  { name: 'Subject', value: 'Test' },
  { name: 'Date', value: 'Mon, 01 Jan 2024 10:00:00 -0500' },
];
const html = {
  mimeType: 'text/html',
  body: { data: Buffer.from('<p>A &amp; &#66;</p>').toString('base64url') },
};
const attachment = { partId: '2', mimeType: 'application/pdf', filename: 'file.pdf' };
const populated = {
  id: 'M',
  ...ids,
  snippet: 'Preview',
  labelIds: ['INBOX', 'SPAM', 'Label_1'],
  raw: 'cmF3',
  payload: {
    headers,
    mimeType: 'multipart/mixed',
    parts: [
      { mimeType: 'text/plain', body: { data: 'VGV4dA' } },
      html,
      { ...attachment, body: { attachmentId: 'A' } },
    ],
  },
};
const sparse = { id: 'M', viewUrl: 'https://mail.google.com/mail/#all/M' };
const metadata = {
  ...sparse,
  sender: 'a@example.org',
  toRecipients: ['b@example.org'],
  ccRecipients: ['c@example.org'],
  bccRecipients: ['d@example.org'],
  date: '2024-01-01T15:00:00Z',
  labelIds: ['INBOX', 'Label_1'],
  addressDisplayNames: [{ emailAddress: 'a@example.org', displayName: 'Ada' }],
};
const minimal = { ...metadata, subject: 'Test', snippet: 'Preview' };
const plain = {
  ...minimal,
  plaintextBody: 'Text',
  attachments: [{ ...attachment, id: 'A' }],
  attachmentIds: ['A'],
};
const full = { ...plain, ...ids, htmlBody: '<p>A &amp; &#66;</p>' };

async function read(
  data: gmail_v1.Schema$Message,
  messageFormat: (typeof formats)[number] | undefined,
  format: string,
  check?: gmail_v1.Schema$MessagePart,
) {
  const get = mock(async (params: { userId: string; id: string; format: string }) => ({
    data: check && params.format === 'full' ? { payload: check } : data,
  }));
  const gmail = { users: { messages: { get } } } as unknown as gmail_v1.Gmail;
  const input = schema.input.parse(
    messageFormat ? { messageId: 'M', messageFormat } : { messageId: 'M' },
  );
  const calls: typeof get.mock.calls = [[{ userId: 'me', id: 'M', format }]];
  if (check) calls.push([{ userId: 'me', id: 'M', format: 'full' }]);
  try {
    return schema.output.parse(await handler(gmail, input));
  } finally {
    expect(get.mock.calls).toEqual(calls);
  }
}

for (const [view, format, expected] of [
  [undefined, 'full', plain],
  ['MESSAGE_FORMAT_UNSPECIFIED', 'full', plain],
  ['PLAIN_TEXT', 'full', plain],
  ['FULL_CONTENT', 'full', full],
  ['MINIMAL', 'metadata', minimal],
  ['METADATA_ONLY', 'metadata', metadata],
] as const) {
  it(`projects ${view ?? 'omitted format'} on populated and sparse messages`, async () => {
    expect(await read(populated, view, format)).toEqual(expected);
    expect(await read({ id: 'M' }, view, format)).toEqual(sparse);
  });
}

it('falls back to text for HTML-only mail', async () => {
  expect(await read({ id: 'M', payload: html }, undefined, 'full')).toEqual({
    ...sparse,
    plaintextBody: 'A & B',
  });
});

for (const view of [
  undefined,
  'MESSAGE_FORMAT_UNSPECIFIED',
  'PLAIN_TEXT',
  'FULL_CONTENT',
] as const) {
  it(`excludes attachment subtrees from the ${view ?? 'default'} body`, async () => {
    const file = { mimeType: 'text/plain', filename: 'notes.txt', partId: '1' };
    const disposition = [{ name: 'Content-Disposition', value: 'attachment' }];
    const text = { data: Buffer.from('Attachment only').toString('base64url') };
    const parts = [
      {
        mimeType: 'multipart/alternative',
        headers: disposition,
        parts: [
          { mimeType: 'text/plain', body: text },
          { mimeType: 'text/html', body: text },
          { ...attachment, body: { attachmentId: 'A' } },
        ],
      },
      html,
      { ...file, headers: disposition, body: text },
    ];
    const payload = { mimeType: 'multipart/mixed', parts };
    expect(await read({ id: 'M', payload }, view, 'full')).toEqual({
      ...sparse,
      attachments: [{ ...attachment, id: 'A' }, file],
      attachmentIds: ['A'],
      ...(view === 'FULL_CONTENT' ? { htmlBody: full.htmlBody } : { plaintextBody: 'A & B' }),
    });
  });
}

it('returns only the ID and raw bytes for body-only MIME', async () => {
  const { payload, ...raw } = populated;
  expect(await read(raw, 'RAW', 'raw', { ...payload, parts: [html] })).toStrictEqual({
    id: 'M',
    raw: 'cmF3',
  });
  expect(await read({ id: 'M' }, 'RAW', 'raw')).toStrictEqual({ id: 'M' });
});

it('rejects RAW for attachments and non-body parts', async () => {
  await expect(read(populated, 'RAW', 'raw')).rejects.toThrow('body-only');
  await expect(
    read({ ...populated, payload: { mimeType: 'image/png' } }, 'RAW', 'raw'),
  ).rejects.toThrow('body-only');
});

it('checks for remote text bodies throughout the follow-up full read for RAW', async () => {
  const raw = { id: 'M', raw: 'UkFX' };
  const inline = { mimeType: 'text/plain', body: { data: 'SGk', size: 2 } };
  const remote = { mimeType: 'text/plain', body: { attachmentId: 'external', size: 5_000_000 } };
  const nested = { mimeType: 'multipart/mixed', parts: [inline, remote] };

  expect(await read(raw, 'RAW', 'raw', inline)).toStrictEqual(raw);
  await expect(read(raw, 'RAW', 'raw', remote)).rejects.toThrow('body-only');
  await expect(read(raw, 'RAW', 'raw', nested)).rejects.toThrow('body-only');
});

for (const view of ['PLAIN_TEXT', 'FULL_CONTENT'] as const) {
  it(`reads bodies Gmail stores behind attachmentId for ${view}`, async () => {
    const stored = (mimeType: string, attachmentId: string) => ({
      mimeType,
      filename: '',
      body: { attachmentId, size: 1_060_393 },
    });
    const payload = {
      mimeType: 'multipart/mixed',
      parts: [
        stored('text/plain', 'P'),
        stored('text/html', 'H'),
        { ...attachment, body: { attachmentId: 'A' } },
        { ...stored('text/plain', 'F'), filename: 'notes.txt' },
      ],
    };
    const content: Record<string, string> = { P: 'Large text', H: '<p>Large HTML</p>' };
    const get = mock(async (_params: unknown) => ({ data: { id: 'M', payload } }));
    const stores = mock(async (params: { userId: string; messageId: string; id: string }) => ({
      data: { data: Buffer.from(content[params.id] ?? '').toString('base64url') },
    }));
    const gmail = {
      users: { messages: { get, attachments: { get: stores } } },
    } as unknown as gmail_v1.Gmail;
    const result = await handler(
      gmail,
      schema.input.parse({ messageId: 'M', messageFormat: view }),
    );
    expect(get.mock.calls).toEqual([[{ userId: 'me', id: 'M', format: 'full' }]]);
    expect(stores.mock.calls).toEqual([
      [{ userId: 'me', messageId: 'M', id: 'P' }],
      [{ userId: 'me', messageId: 'M', id: 'H' }],
    ]);
    expect(schema.output.parse(result)).toEqual({
      ...sparse,
      plaintextBody: 'Large text',
      ...(view === 'FULL_CONTENT' ? { htmlBody: '<p>Large HTML</p>' } : {}),
      attachments: [
        { ...attachment, id: 'A' },
        { id: 'F', filename: 'notes.txt', mimeType: 'text/plain' },
      ],
      attachmentIds: ['A', 'F'],
    });
  });
}

for (const view of ['PLAIN_TEXT', 'FULL_CONTENT'] as const) {
  it(`reads a stored body inside a part with an attachment disposition for ${view}`, async () => {
    const inline = { data: Buffer.from('<p>Attachment only</p>').toString('base64url') };
    const file = { mimeType: 'text/html', filename: 'notes.html', partId: '1' };
    const container = {
      mimeType: 'multipart/mixed',
      filename: '',
      headers: [{ name: 'Content-Disposition', value: 'attachment' }],
      body: { size: 0 },
      parts: [
        { mimeType: 'text/html', body: inline },
        { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY', size: 1_267_948 } },
        { ...attachment, body: { attachmentId: 'A' } },
      ],
    };
    const payload = { mimeType: 'multipart/mixed', parts: [container, { ...file, body: inline }] };
    const stores = mock(async (_params: { userId: string; messageId: string; id: string }) => ({
      data: { data: Buffer.from('REAL BODY').toString('base64url') },
    }));
    const gmail = {
      users: {
        messages: {
          get: async () => ({ data: { id: 'M', payload } }),
          attachments: { get: stores },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = await handler(
      gmail,
      schema.input.parse({ messageId: 'M', messageFormat: view }),
    );
    expect(stores.mock.calls).toEqual([[{ userId: 'me', messageId: 'M', id: 'BODY' }]]);
    expect(schema.output.parse(result)).toEqual({
      ...sparse,
      plaintextBody: 'REAL BODY',
      attachments: [{ ...attachment, id: 'A' }, file],
      attachmentIds: ['A'],
    });
  });
}

for (const view of ['PLAIN_TEXT', 'FULL_CONTENT'] as const) {
  it(`reads a stored body beside a sibling that carries the disposition itself for ${view}`, async () => {
    const headers = [{ name: 'Content-Disposition', value: 'attachment' }];
    const container = {
      mimeType: 'multipart/mixed',
      filename: '',
      headers,
      body: { size: 0 },
      parts: [
        {
          mimeType: 'text/plain',
          filename: '',
          headers,
          body: { data: Buffer.from('INNER').toString('base64url') },
        },
        { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY', size: 1_267_948 } },
      ],
    };
    const payload = { mimeType: 'multipart/mixed', parts: [container] };
    const stores = mock(async (_params: { userId: string; messageId: string; id: string }) => ({
      data: { data: Buffer.from('REAL BODY').toString('base64url') },
    }));
    const gmail = {
      users: {
        messages: {
          get: async () => ({ data: { id: 'M', payload } }),
          attachments: { get: stores },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = await handler(
      gmail,
      schema.input.parse({ messageId: 'M', messageFormat: view }),
    );
    expect(stores.mock.calls).toEqual([[{ userId: 'me', messageId: 'M', id: 'BODY' }]]);
    // The stored part is the body, so its ID is no longer listed.
    expect(schema.output.parse(result)).toEqual({ ...sparse, plaintextBody: 'REAL BODY' });
  });
}

for (const view of ['PLAIN_TEXT', 'FULL_CONTENT'] as const) {
  it(`reads a stored body behind text in place inside a part with an attachment disposition for ${view}`, async () => {
    const container = {
      mimeType: 'multipart/mixed',
      filename: '',
      headers: [{ name: 'Content-Disposition', value: 'attachment' }],
      body: { size: 0 },
      parts: [
        {
          mimeType: 'text/plain',
          filename: '',
          body: { data: Buffer.from('INLINE').toString('base64url') },
        },
        { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY', size: 1_268_425 } },
      ],
    };
    const payload = { mimeType: 'multipart/mixed', parts: [container] };
    const stores = mock(async (_params: { userId: string; messageId: string; id: string }) => ({
      data: { data: Buffer.from('REAL BODY').toString('base64url') },
    }));
    const gmail = {
      users: {
        messages: {
          get: async () => ({ data: { id: 'M', payload } }),
          attachments: { get: stores },
        },
      },
    } as unknown as gmail_v1.Gmail;
    const result = schema.output.parse(
      await handler(gmail, schema.input.parse({ messageId: 'M', messageFormat: view })),
    );
    expect(stores.mock.calls).toEqual([[{ userId: 'me', messageId: 'M', id: 'BODY' }]]);
    // The tool strips the text in place, so the stored part is the body.
    expect(result).toEqual({ ...sparse, plaintextBody: 'REAL BODY' });
    // Its ID is in neither attachment field.
    expect(result.attachments).toBeUndefined();
    expect(result.attachmentIds).toBeUndefined();
  });
}

const textFile = { mimeType: 'text/plain', filename: 'notes.txt' };
for (const [preceding, first, listed] of [
  ['a text file with inline data', textFile, { attachments: [textFile] }],
  [
    'text with an attachment disposition',
    { filename: '', headers: [{ name: 'Content-Disposition', value: 'attachment' }] },
    {},
  ],
] satisfies [string, gmail_v1.Schema$MessagePart, object][]) {
  it(`returns the stored body, not ${preceding} that precedes it`, async () => {
    const data = Buffer.from('FILE').toString('base64url');
    const body = { mimeType: 'text/plain', filename: '', body: { attachmentId: 'BODY', size: 9 } };
    const payload = {
      mimeType: 'multipart/mixed',
      parts: [{ mimeType: 'text/plain', ...first, body: { data } }, body],
    };
    const stores = mock(async (_params: { userId: string; messageId: string; id: string }) => ({
      data: { data: Buffer.from('REAL BODY').toString('base64url') },
    }));
    const gmail = {
      users: {
        messages: {
          get: async () => ({ data: { id: 'M', payload } }),
          attachments: { get: stores },
        },
      },
    } as unknown as gmail_v1.Gmail;
    for (const messageFormat of ['PLAIN_TEXT', 'FULL_CONTENT']) {
      const result = await handler(gmail, schema.input.parse({ messageId: 'M', messageFormat }));
      // The stored part is the body, so its ID is not listed; a named file still is.
      expect(schema.output.parse(result)).toEqual({
        ...sparse,
        plaintextBody: 'REAL BODY',
        ...listed,
      });
    }
    expect(stores.mock.calls).toEqual([
      [{ userId: 'me', messageId: 'M', id: 'BODY' }],
      [{ userId: 'me', messageId: 'M', id: 'BODY' }],
    ]);
  });
}
