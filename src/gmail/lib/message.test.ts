import { describe, expect, it, spyOn } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import * as fc from 'fast-check';
import { Message } from '../entities/Message.js';
import { MAX_MESSAGE_BYTES } from './limits.js';
import {
  buildMessageBytes,
  plainTextToHtml,
  projectDraft,
  projectMessage,
  resolveReplyContext,
} from './message.js';
import { encodeQuotedPrintable } from './quoted-printable.js';

const decode = (bytes: Buffer) => bytes.toString('utf8');
const b64 = (s: string) => Buffer.from(s).toString('base64url');

/**
 * The quoted-printable body of a message's text part of the given type, as
 * emitted (still encoded); undefined when there is no such part.
 */
function textPart(message: string, type: 'text/plain' | 'text/html'): string | undefined {
  const part = new RegExp(
    `Content-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n([\\s\\S]*?)(?:\r\n\r\n--|$)`,
  );
  return message.match(part)?.[1];
}

/** The longest line of a message, in octets. */
function longestLine(message: string): number {
  return Math.max(...message.split('\r\n').map((line) => Buffer.byteLength(line)));
}

/**
 * The text a browser lays out for a derived HTML alternative under
 * `white-space: normal`, for the markup plainTextToHtml emits: `<br>` breaks
 * the line, a `white-space:pre` span keeps its tabs, `&nbsp;` keeps its
 * space, and any other run of spaces, tabs, and newlines collapses to one
 * space, dropped at either end of a line.
 */
function rendered(html: string): string {
  if (html === '') {
    return '';
  }
  const inner = html.match(/^<div>([\s\S]*)<\/div>$/)?.[1];
  expect(inner).toBeDefined();
  return (inner ?? '')
    .split('<br>')
    .map((line) => {
      const laidOut = line
        .replace(/<span style="white-space:pre">(\t+)<\/span>/g, (_, tabs: string) =>
          '\uE000'.repeat(tabs.length),
        )
        .replace(/[\t\n ]+/g, ' ')
        .replace(/^ | $/g, '');
      expect(laidOut).not.toMatch(/[<>]/);
      return laidOut
        .replace(/&nbsp;/g, ' ')
        .replace(/\uE000/g, '\t')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');
    })
    .join('\n');
}

/** Plain text as its derived alternative should render: blank outer lines dropped. */
function trimmedLines(body: string): string {
  const lines = body.split(/\r\n|\r|\n/);
  while (lines.length > 0 && /^\s*$/.test(lines[0] ?? '')) {
    lines.shift();
  }
  while (lines.length > 0 && /^\s*$/.test(lines.at(-1) ?? '')) {
    lines.pop();
  }
  return lines.join('\n');
}

describe('plainTextToHtml', () => {
  it.each([
    ['', ''],
    [' \t\r\n \n', ''],
    ['a\n\nb', '<div>a<br>\n<br>\nb</div>'],
    ['a\nb', '<div>a<br>\nb</div>'],
    ['\n\na\n\n\nb\n\n', '<div>a<br>\n<br>\n<br>\nb</div>'],
    ['a\r\nb\r\n\r\nc\rd', '<div>a<br>\nb<br>\n<br>\nc<br>\nd</div>'],
    ['a\n \t\nb', '<div>a<br>\n&nbsp;<span style="white-space:pre">\t</span><br>\nb</div>'],
    ['\n    indented', '<div>&nbsp;&nbsp;&nbsp;&nbsp;indented</div>'],
    ['one two  three   four', '<div>one two&nbsp; three&nbsp; &nbsp;four</div>'],
    ['trailing  ', '<div>trailing&nbsp;&nbsp;</div>'],
    [
      'a\tb \t c',
      '<div>a<span style="white-space:pre">\t</span>b&nbsp;<span style="white-space:pre">\t</span>&nbsp;c</div>',
    ],
    [`<&"'> &amp;`, '<div>&lt;&amp;&quot;&#39;&gt; &amp;amp;</div>'],
  ])('converts %j to %j', (body, html) => {
    expect(plainTextToHtml(body)).toBe(html);
  });

  it.each([
    ['indentation', '    indented four\n        indented eight\nflush'],
    ['aligned columns', 'item      qty   price\nwidget      2    9.99\ngadget     12  120.00'],
    ['tabs', 'name\tqty\tprice\n\twidget\t2\t9.99\n\t\tnested'],
    ['runs of spaces', 'one  two   three    four'],
    ['blank inner lines', 'a\n\n\n   \nb'],
  ])('renders %s exactly as the plain text', (_, body) => {
    expect(rendered(plainTextToHtml(body))).toBe(body);
  });

  it('drops only blank outer lines, keeping the first line indented', () => {
    expect(rendered(plainTextToHtml('\n \t\n    first\nlast  \n\n'))).toBe('    first\nlast  ');
  });

  it('renders any text as written, apart from blank outer lines', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom('a', 'é', '日', ' ', ' ', '\t', '\n', '\r', '<', '&', ';'), {
          maxLength: 60,
        }),
        (chars) => {
          const body = chars.join('');
          expect(rendered(plainTextToHtml(body))).toBe(trimmedLines(body));
        },
      ),
      { numRuns: 1000 },
    );
  });
});

describe('buildMessageBytes', () => {
  const from = 'me@example.com';

  it('derives an HTML alternative from body, with From and To', () => {
    const out = decode(buildMessageBytes({ from, to: ['a@b.com'], subject: 'S', body: 'a\n\nb' }));
    expect(out).toContain('From: <me@example.com>');
    expect(out).toContain('a@b.com');
    expect(out).toContain('Content-Type: multipart/alternative');
    expect(textPart(out, 'text/plain')).toBe('a\r\n\r\nb');
    expect(textPart(out, 'text/html')).toBe('<div>a<br>\r\n<br>\r\nb</div>');
  });

  // RFC 5322 §2.1.1 caps a line at 998 octets; quoted-printable keeps every
  // body line within 76, whatever the input.
  const paragraph = Array.from({ length: 1000 }, (_, i) => `word${i % 10}`).join(' ');
  const url = `https://example.com/${'a1b2c3d4'.repeat(400)}?q=1&r=2`;
  it.each([
    ['a single 5,000-character paragraph with spaces', paragraph.slice(0, 5000)],
    ['a long line with no spaces (a URL)', `See ${url}\n${url}`],
    ['indentation', '    indented four\n        indented eight\nflush'],
    ['aligned columns', 'item      qty   price\nwidget      2    9.99\ngadget     12  120.00'],
    ['tabs', 'name\tqty\tprice\n\twidget\t2\t9.99'],
    ['non-ASCII text', `Grüße aus Köln, 日本語のテキスト, emoji 🎉\n${'日本語'.repeat(500)}`],
  ])('keeps every line within 76 octets and renders whitespace as written: %s', (_, body) => {
    expect(paragraph.slice(0, 5000)).toHaveLength(5000);
    const out = decode(buildMessageBytes({ from, to: ['a@b.com'], subject: 'S', body }));
    expect(longestLine(out)).toBeLessThanOrEqual(76);
    expect(textPart(out, 'text/plain')).toBe(encodeQuotedPrintable(body));
    const html = plainTextToHtml(body);
    expect(textPart(out, 'text/html')).toBe(encodeQuotedPrintable(html));
    expect(rendered(html)).toBe(body);
  });

  it('keeps a long supplied htmlBody within 76 octets per line', () => {
    const htmlBody = `<p>${'x'.repeat(5000)}</p>`;
    const out = decode(buildMessageBytes({ from, to: ['a@b.com'], subject: 'S', htmlBody }));
    expect(longestLine(out)).toBeLessThanOrEqual(76);
    expect(textPart(out, 'text/html')).toBe(encodeQuotedPrintable(htmlBody));
  });

  it('keeps an omitted body as a single empty plain-text part', () => {
    const out = decode(buildMessageBytes({ from, to: ['a@b.com'] }));
    expect(out).toContain('Content-Type: text/plain');
    expect(out).not.toContain('text/html');
    expect(out).not.toContain('multipart/');
  });

  it.each(['', '<p title="a & b">  Hello &amp; goodbye\n</p>'])(
    'uses supplied HTML unchanged in place of the derived part: %j',
    (htmlBody) => {
      const out = decode(buildMessageBytes({ from, to: ['a@b.com'], body: 'plain', htmlBody }));
      expect(textPart(out, 'text/html')).toBe(encodeQuotedPrintable(htmlBody));
      expect(out).not.toContain('<div>plain</div>');
    },
  );

  it('adds an HTML alternative for an explicitly empty body', () => {
    const out = decode(buildMessageBytes({ from, to: ['a@b.com'], body: '' }));
    expect(out).toContain('Content-Type: multipart/alternative');
    expect(out).toContain('Content-Type: text/plain');
    expect(out).toContain('Content-Type: text/html');
  });

  it('HTML only', () => {
    const out = decode(buildMessageBytes({ from, to: ['a@b.com'], htmlBody: '<b>hi</b>' }));
    expect(out).toContain('Content-Type: text/html');
    expect(out).toContain('<b>hi</b>');
  });

  it('multipart/alternative when both bodies given, with cc/bcc and reply headers', () => {
    const out = decode(
      buildMessageBytes({
        from,
        to: ['a@b.com'],
        cc: ['c@b.com'],
        bcc: ['d@b.com'],
        body: 'plain',
        htmlBody: '<b>hi</b>',
        inReplyTo: '<x@y>',
      }),
    );
    expect(out).toContain('Content-Type: multipart/alternative');
    expect(out).toContain('c@b.com');
    expect(out).toContain('d@b.com');
    expect(out).toContain('In-Reply-To: <x@y>');
    expect(out).toContain('References: <x@y>');
    expect(out).toContain('plain');
    expect(out).toContain('<b>hi</b>');
  });

  it('RFC 2047-encodes a non-ASCII subject (the hand-rolled builder could not)', () => {
    const out = decode(
      buildMessageBytes({ from, to: ['a@b.com'], subject: '🚀 Launch', body: 'x' }),
    );
    expect(out).toMatch(/Subject: =\?utf-8\?B\?/i);
    expect(out).not.toContain('Subject: 🚀 Launch');
  });

  it('multipart/mixed with an attachment part, bodies intact', () => {
    const data = Buffer.from('pdf bytes').toString('base64');
    const out = decode(
      buildMessageBytes({
        from,
        to: ['a@b.com'],
        body: 'plain',
        htmlBody: '<b>hi</b>',
        attachments: [{ filename: 'packet.pdf', contentType: 'application/pdf', data }],
      }),
    );
    expect(out).toContain('Content-Type: multipart/mixed');
    expect(out).toContain('Content-Type: application/pdf; name="packet.pdf"');
    expect(out).toContain('Content-Disposition: attachment; filename="packet.pdf"');
    expect(out).toContain('Content-Transfer-Encoding: base64');
    expect(out).toContain(data);
    expect(out).toContain('plain');
    expect(out).toContain('<b>hi</b>');
  });

  it('wraps the derived alternative in multipart/mixed with attachments', () => {
    const data = Buffer.from('pdf bytes').toString('base64');
    const out = decode(
      buildMessageBytes({
        from,
        to: ['a@b.com'],
        body: 'a\n\nb',
        attachments: [{ filename: 'packet.pdf', contentType: 'application/pdf', data }],
      }),
    );
    const mixed = out.match(/Content-Type: multipart\/mixed; boundary=(\w+)/);
    const alternative = out.match(/Content-Type: multipart\/alternative; boundary=(\w+)/);
    expect(mixed).not.toBeNull();
    expect(alternative).not.toBeNull();
    expect(out).toContain(`--${mixed?.[1]}\r\nContent-Type: multipart/alternative`);
    expect(out).toContain(`--${alternative?.[1]}\r\nContent-Type: text/plain`);
    expect(out).toContain(`--${alternative?.[1]}\r\nContent-Type: text/html`);
    expect(textPart(out, 'text/plain')).toBe('a\r\n\r\nb');
    expect(textPart(out, 'text/html')).toBe('<div>a<br>\r\n<br>\r\nb</div>');
    expect(out).toContain(
      `--${alternative?.[1]}--\r\n--${mixed?.[1]}\r\nContent-Type: application/pdf`,
    );
    expect(out).toContain('Content-Disposition: attachment; filename="packet.pdf"');
    expect(out).toContain(data);
  });

  it('strips CR/LF from header fields to block header injection', () => {
    const out = decode(
      buildMessageBytes({
        from,
        to: ['"V" <v@x.com>\r\nBcc: attacker@evil.com'],
        subject: 'hi\r\nX-Evil: yes',
        body: 'b',
      }),
    );
    expect(out).not.toMatch(/^Bcc:/im);
    expect(out).not.toMatch(/^X-Evil:/im);
  });
});

describe('projectMessage', () => {
  it('walks nested parts for both bodies and collects attachment ids', () => {
    const message: gmail_v1.Schema$Message = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/mixed',
        headers: [{ name: 'From', value: 'a@b.com' }],
        parts: [
          {
            mimeType: 'multipart/alternative',
            parts: [
              { mimeType: 'text/plain', body: { data: b64('plain') } },
              { mimeType: 'text/html', body: { data: b64('<p>html</p>') } },
            ],
          },
          { mimeType: 'application/pdf', body: { attachmentId: 'ATT1' } },
        ],
      },
    };
    const result = projectMessage(message);
    expect(result).toMatchObject({
      id: 'M1',
      sender: { address: 'a@b.com' },
      plaintextBody: 'plain',
      htmlBody: '<p>html</p>',
      attachmentIds: ['ATT1'],
    });
  });
});

describe('projectMessage body extraction', () => {
  const withPayload = (payload: gmail_v1.Schema$MessagePart): gmail_v1.Schema$Message => ({
    id: 'M1',
    payload,
  });

  it('extracts an html-only message with no plaintext part', () => {
    const result = projectMessage(
      withPayload({ mimeType: 'text/html', body: { data: b64('<p>only html</p>') } }),
    );
    expect(result.htmlBody).toBe('<p>only html</p>');
    expect(result.plaintextBody).toBeUndefined();
  });

  it('collects attachment ids with no text body present', () => {
    const result = projectMessage(
      withPayload({
        mimeType: 'multipart/mixed',
        parts: [{ mimeType: 'application/pdf', body: { attachmentId: 'ATT1' } }],
      }),
    );
    expect(result.attachmentIds).toEqual(['ATT1']);
    expect(result.plaintextBody).toBeUndefined();
    expect(result.htmlBody).toBeUndefined();
  });

  it('treats an empty body as no body', () => {
    const result = projectMessage(withPayload({ mimeType: 'text/plain', body: { data: b64('') } }));
    expect(result.plaintextBody).toBeUndefined();
  });

  it('ignores a part whose mimeType is absent', () => {
    const result = projectMessage(withPayload({ body: { data: b64('orphan') } }));
    expect(result.plaintextBody).toBeUndefined();
    expect(result.htmlBody).toBeUndefined();
  });

  it('finds a text/plain part nested several levels deep', () => {
    const result = projectMessage(
      withPayload({
        mimeType: 'multipart/mixed',
        parts: [
          {
            mimeType: 'multipart/related',
            parts: [
              {
                mimeType: 'multipart/alternative',
                parts: [{ mimeType: 'text/plain', body: { data: b64('deep') } }],
              },
            ],
          },
        ],
      }),
    );
    expect(result.plaintextBody).toBe('deep');
  });

  it('round-trips a non-ASCII body through base64url decoding', () => {
    const body = 'café ☕ 日本語';
    const result = projectMessage(
      withPayload({ mimeType: 'text/plain', body: { data: b64(body) } }),
    );
    expect(result.plaintextBody).toBe(body);
  });

  it('handles a message with no payload', () => {
    const result = projectMessage({ id: 'M1' });
    expect(result.attachmentIds).toBeUndefined();
    expect(result.plaintextBody).toBeUndefined();
    expect(result.toRecipients).toBeUndefined();
    expect(result.sender).toBeUndefined();
  });
});

describe('projectMessage hostile-input guards', () => {
  it('bounds an oversized address header instead of parsing all of it', () => {
    const value = 'a@b.com,'.repeat(20_000); // ~160KB, over the 100KB cap
    const result = projectMessage({ id: 'M1', payload: { headers: [{ name: 'To', value }] } });
    expect(result.toRecipients?.length).toBeLessThan(20_000); // truncated before parse
    expect(result.toRecipients?.[0]).toEqual({ address: 'a@b.com' });
  });

  it('stops flattening pathologically nested address groups', () => {
    const value = `${'g:'.repeat(200)}a@b.com${';'.repeat(200)}`;
    const result = projectMessage({ id: 'M1', payload: { headers: [{ name: 'To', value }] } });
    expect(result.toRecipients).toEqual([]); // leaf is past the group-depth cap
  });

  it('stops walking a pathologically deep MIME tree', () => {
    let part: gmail_v1.Schema$MessagePart = {
      mimeType: 'application/pdf',
      body: { attachmentId: 'DEEP' },
    };
    for (let i = 0; i < 150; i += 1) {
      part = { mimeType: 'multipart/mixed', parts: [part] };
    }
    const result = projectMessage({ id: 'M1', payload: part });
    expect(result.attachmentIds).toBeUndefined(); // leaf is past the depth cap
  });
});

describe('projectMessage address parsing', () => {
  const withHeaders = (headers: { name: string; value: string }[]): gmail_v1.Schema$Message => ({
    id: 'M1',
    payload: { headers },
  });

  it('keeps a comma in a quoted display name as one address', () => {
    const result = projectMessage(
      withHeaders([{ name: 'To', value: '"Doe, John" <john@x.com>, jane@y.com' }]),
    );
    expect(result.toRecipients).toEqual([
      { name: 'Doe, John', address: 'john@x.com' },
      { address: 'jane@y.com' },
    ]);
  });

  it('keeps the sender display name alongside the address', () => {
    const result = projectMessage(withHeaders([{ name: 'From', value: 'Jane Roe <jane@y.com>' }]));
    expect(result.sender).toEqual({ name: 'Jane Roe', address: 'jane@y.com' });
  });

  it('flattens an RFC 5322 group into its member addresses', () => {
    const result = projectMessage(withHeaders([{ name: 'Cc', value: 'Team: a@x.com, b@y.com;' }]));
    expect(result.ccRecipients).toEqual([{ address: 'a@x.com' }, { address: 'b@y.com' }]);
  });

  it('omits recipient lists for absent headers', () => {
    const result = projectMessage(withHeaders([]));
    expect(result.toRecipients).toBeUndefined();
    expect(result.ccRecipients).toBeUndefined();
    expect(result.sender).toBeUndefined();
  });
});

describe('projectDraft', () => {
  it('handles a missing message gracefully', () => {
    expect(JSON.stringify(projectDraft({ id: 'D1' }))).toBe('{"id":"D1"}');
  });

  it('only exposes raw MIME for RAW responses', () => {
    const draft = { id: 'D1', message: { raw: 'YWJj' } };
    expect(projectDraft(draft).raw).toBeUndefined();
    expect(projectDraft(draft, 'raw').raw).toBe('YWJj');
  });
});

describe('message upload limit', () => {
  /**
   * ASCII lines of at most 76 characters, which quoted-printable leaves as
   * they are, joined by line breaks (CRLF on the wire): `size` encoded bytes.
   */
  function encodedFiller(size: number): string {
    const lineCount = Math.ceil((size + 2) / 78);
    let chars = size - 2 * (lineCount - 1);
    const lines: string[] = [];
    for (let i = 0; i < lineCount; i++) {
      const length = Math.min(76, chars);
      lines.push('a'.repeat(length));
      chars -= length;
    }
    return lines.join('\n');
  }

  it('accepts exactly the limit in complete encoded MIME bytes and refuses one more', () => {
    const random = spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const args = { from: 'me@example.com', to: ['a@b.com'], subject: 'Größe' };
      const overhead = buildMessageBytes({ ...args, htmlBody: '' }).byteLength;
      const htmlBody = encodedFiller(MAX_MESSAGE_BYTES - overhead);
      expect(buildMessageBytes({ ...args, htmlBody }).byteLength).toBe(MAX_MESSAGE_BYTES);
      expect(() =>
        buildMessageBytes({ ...args, htmlBody: encodedFiller(MAX_MESSAGE_BYTES - overhead + 1) }),
      ).toThrow(
        'The encoded message is 36700161 bytes; this server caps compose uploads at ' +
          '36700160 bytes (35 MiB).',
      );
    } finally {
      random.mockRestore();
    }
  });
});

it('preserves message history checkpoints and omits null or absent IDs', () => {
  for (const message of [
    { id: 'M1', historyId: '123' },
    { id: 'M1', historyId: null },
    { id: 'M1' },
  ]) {
    const result = projectMessage(message);
    expect(result.historyId).toBe(message.historyId ?? undefined);
    expect(() => Message.parse(result)).not.toThrow();
  }
});

describe('resolveReplyContext', () => {
  type Captured = { params?: gmail_v1.Params$Resource$Users$Messages$Get };

  function fakeGmail(captured: Captured, data: gmail_v1.Schema$Message): gmail_v1.Gmail {
    return {
      users: {
        messages: {
          get: async (params: gmail_v1.Params$Resource$Users$Messages$Get) => {
            captured.params = params;
            return { data };
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
  }

  it('reads the thread id and Message-ID of the original, matching the header name in any case', async () => {
    const captured: Captured = {};
    const context = await resolveReplyContext(
      fakeGmail(captured, {
        threadId: 'T9',
        payload: {
          headers: [
            { name: 'Subject', value: 'Hi' },
            { name: 'message-id', value: '<orig@x>' },
          ],
        },
      }),
      'M1',
    );
    expect(captured.params).toEqual({
      userId: 'me',
      id: 'M1',
      format: 'metadata',
      metadataHeaders: ['Message-ID'],
    });
    expect(context).toEqual({ threadId: 'T9', inReplyTo: '<orig@x>' });
  });

  it('leaves inReplyTo undefined when the original carries no Message-ID header', async () => {
    const captured: Captured = {};
    const context = await resolveReplyContext(
      fakeGmail(captured, {
        threadId: 'T9',
        payload: { headers: [{ name: 'Subject', value: 'Hi' }] },
      }),
      'M1',
    );
    expect(context.threadId).toBe('T9');
    expect(context.inReplyTo).toBeUndefined();
    expect(await resolveReplyContext(fakeGmail(captured, {}), 'M2')).toEqual({
      threadId: undefined,
      inReplyTo: undefined,
    });
  });
});
