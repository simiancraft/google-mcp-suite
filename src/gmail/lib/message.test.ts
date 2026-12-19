import { describe, expect, it, spyOn } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import * as fc from 'fast-check';
import { MAX_DOWNLOAD_BYTES } from '../../lib/limits.js';
import { Message } from '../entities/Message.js';
import { MAX_MESSAGE_BYTES } from './limits.js';
import {
  buildMessageBytes,
  plainTextToHtml,
  projectDraft,
  projectMessage,
  readStoredBodies,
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

  it('never takes a body from a file part or from inside one', () => {
    const body = (mimeType: string, text: string) => ({ mimeType, body: { data: b64(text) } });
    const disposition = [{ name: 'Content-Disposition', value: 'attachment' }];
    const files: gmail_v1.Schema$MessagePart[] = [
      { ...body('text/plain', 'named file'), filename: 'notes.txt' },
      // The rule, not a shape Gmail was seen to return: an id makes a disposed part a file.
      {
        mimeType: 'text/html',
        headers: disposition,
        body: { attachmentId: 'DISPOSED', data: b64('<p>disposed file</p>') },
      },
      { mimeType: 'multipart/mixed', filename: 'x.eml', parts: [body('text/plain', 'in file')] },
      // A whole message held apart: the text inside is not this message's body.
      {
        mimeType: 'message/rfc822',
        body: { attachmentId: 'WHOLE' },
        parts: [body('text/html', '<p>in stored message</p>')],
      },
    ];
    const filesOnly = projectMessage(withPayload({ mimeType: 'multipart/mixed', parts: files }));
    expect(filesOnly.plaintextBody).toBeUndefined();
    expect(filesOnly.htmlBody).toBeUndefined();

    const message = withPayload({
      mimeType: 'multipart/mixed',
      parts: [...files, body('text/plain', 'the body'), body('text/html', '<p>the body</p>')],
    });
    const result = projectMessage(message);
    expect(result.plaintextBody).toBe('the body');
    expect(result.htmlBody).toBe('<p>the body</p>');
    expect(result.attachments).toContainEqual({ filename: 'notes.txt', mimeType: 'text/plain' });
    expect(result.attachmentIds).toEqual(['DISPOSED', 'WHOLE']);
    expect(projectDraft({ id: 'D1', message })).toMatchObject({
      plaintextBody: 'the body',
      htmlBody: '<p>the body</p>',
    });
  });

  // Gmail leaves a text part with an `attachment` disposition and no filename
  // in place, with no attachmentId (observed live on 2026-12-19). Nothing
  // lists or downloads it, so it is the body when the message has no genuine
  // body of that type.
  const disposedText = (text: string): gmail_v1.Schema$MessagePart => ({
    mimeType: 'text/plain',
    filename: '',
    headers: [{ name: 'Content-Disposition', value: 'attachment' }],
    body: { data: b64(text), size: text.length },
  });
  const genuineText = (mimeType: string, text: string): gmail_v1.Schema$MessagePart => ({
    mimeType,
    filename: '',
    body: { data: b64(text) },
  });
  const mixed = (...parts: gmail_v1.Schema$MessagePart[]) =>
    withPayload({ mimeType: 'multipart/mixed', filename: '', parts });

  it('keeps text that is a file only by its disposition as the body', () => {
    const message = mixed(disposedText('DISPOSED TEXT'));
    const result = projectMessage(message);
    expect(result.plaintextBody).toBe('DISPOSED TEXT');
    expect(result.htmlBody).toBeUndefined();
    expect(result.attachments).toBeUndefined();
    expect(result.attachmentIds).toBeUndefined();
    expect(projectDraft({ id: 'D1', message }).plaintextBody).toBe('DISPOSED TEXT');
  });

  it('puts a genuine body of the same type ahead of such text, on either side of it', () => {
    const body = genuineText('text/plain', 'BODY TEXT');
    for (const message of [
      mixed(disposedText('DISPOSED TEXT'), body),
      mixed(body, disposedText('DISPOSED TEXT')),
    ]) {
      const result = projectMessage(message);
      expect(result.plaintextBody).toBe('BODY TEXT');
      expect(result.attachments).toBeUndefined();
      expect(projectDraft({ id: 'D1', message }).plaintextBody).toBe('BODY TEXT');
    }
  });

  it('falls back per type: a genuine body of the other type does not displace such text', () => {
    const message = mixed(disposedText('DISPOSED TEXT'), genuineText('text/html', '<p>body</p>'));
    expect(projectMessage(message)).toMatchObject({
      plaintextBody: 'DISPOSED TEXT',
      htmlBody: '<p>body</p>',
    });
    // An empty genuine part is no body, so the fallback still stands.
    const empty = mixed(disposedText('DISPOSED TEXT'), { mimeType: 'text/plain', body: {} });
    expect(projectMessage(empty).plaintextBody).toBe('DISPOSED TEXT');
  });

  it('treats text inside a part with that disposition as the same fallback', () => {
    const container: gmail_v1.Schema$MessagePart = {
      mimeType: 'multipart/mixed',
      filename: '',
      headers: [{ name: 'Content-Disposition', value: 'attachment' }],
      parts: [genuineText('text/plain', 'IN DISPOSED')],
    };
    expect(projectMessage(mixed(container)).plaintextBody).toBe('IN DISPOSED');
    const message = mixed(container, genuineText('text/plain', 'BODY TEXT'));
    expect(projectMessage(message).plaintextBody).toBe('BODY TEXT');
  });

  it('inside a part with that disposition, puts text with none of its own ahead of a sibling that has one', () => {
    const disposed = (...parts: gmail_v1.Schema$MessagePart[]): gmail_v1.Schema$MessagePart => ({
      mimeType: 'multipart/mixed',
      filename: '',
      headers: [{ name: 'Content-Disposition', value: 'attachment' }],
      parts,
    });
    const own = disposedText('OWN DISPOSITION');
    const inherited = genuineText('text/plain', 'INHERITED');
    const nested: gmail_v1.Schema$MessagePart = {
      mimeType: 'multipart/alternative',
      filename: '',
      parts: [inherited],
    };
    for (const message of [
      mixed(disposed(own, inherited)),
      mixed(disposed(inherited, own)),
      mixed(disposed(own, nested)),
      withPayload(disposed(own, inherited)),
    ]) {
      expect(projectMessage(message).plaintextBody).toBe('INHERITED');
      expect(projectDraft({ id: 'D1', message }).plaintextBody).toBe('INHERITED');
    }
    // A child part that carries the disposition ranks with a text sibling that
    // carries it: the two keep the order of the message.
    expect(projectMessage(mixed(disposed(own, disposed(inherited)))).plaintextBody).toBe(
      'OWN DISPOSITION',
    );
    expect(projectMessage(mixed(disposed(disposed(inherited), own))).plaintextBody).toBe(
      'INHERITED',
    );
    // Outside such a part the fallbacks keep the order of the message.
    const plain: gmail_v1.Schema$MessagePart = { mimeType: 'multipart/mixed', parts: [inherited] };
    expect(projectMessage(mixed(own, disposed(inherited))).plaintextBody).toBe('OWN DISPOSITION');
    expect(
      projectMessage(mixed(own, { ...plain, parts: [disposedText('LATER')] })).plaintextBody,
    ).toBe('OWN DISPOSITION');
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

describe('stored bodies', () => {
  /** A client whose only operation is the attachment read, serving `content` by id. */
  function storedGmail(content: Record<string, string | undefined>) {
    const calls: gmail_v1.Params$Resource$Users$Messages$Attachments$Get[] = [];
    const gmail = {
      users: {
        messages: {
          attachments: {
            get: async (params: gmail_v1.Params$Resource$Users$Messages$Attachments$Get) => {
              calls.push(params);
              return { data: { data: content[params.id ?? ''] } };
            },
          },
        },
      },
    } as unknown as gmail_v1.Gmail;
    return { gmail, calls };
  }
  /** The message `readStoredBodies` returns, for the tests that do not look at the holders. */
  const withStoredBodies = async (gmail: gmail_v1.Gmail, message: gmail_v1.Schema$Message) =>
    (await readStoredBodies(gmail, message)).message;
  const stored = (mimeType: string, attachmentId: string, size = 1_060_393) => ({
    mimeType,
    filename: '',
    body: { attachmentId, size },
  });
  const pdf = { mimeType: 'application/pdf', filename: 'a.pdf', body: { attachmentId: 'ATT1' } };

  it('reads a stored HTML body and stops listing it as an attachment', async () => {
    const message: gmail_v1.Schema$Message = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          {
            mimeType: 'multipart/alternative',
            parts: [
              { mimeType: 'text/plain', body: { data: b64('plain') } },
              stored('text/html', 'BODY'),
            ],
          },
          pdf,
        ],
      },
    };
    const before = structuredClone(message);
    expect(projectMessage(message)).toMatchObject({ attachmentIds: ['BODY', 'ATT1'] });
    expect(projectMessage(message).htmlBody).toBeUndefined();

    const { gmail, calls } = storedGmail({ BODY: b64('<p>large</p>') });
    const result = projectMessage(await withStoredBodies(gmail, message));
    expect(calls).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    expect(result.plaintextBody).toBe('plain');
    expect(result.htmlBody).toBe('<p>large</p>');
    expect(result.attachments).toEqual([{ id: 'ATT1', filename: 'a.pdf', mimeType: pdf.mimeType }]);
    expect(result.attachmentIds).toEqual(['ATT1']);
    expect(message).toEqual(before);
    expect(() => Message.parse(result)).not.toThrow();
  });

  it('reads both stored bodies, and a single-part stored body', async () => {
    const both = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/alternative',
        parts: [stored('text/plain', 'P'), stored('text/html', 'H')],
      },
    };
    const first = storedGmail({ P: b64('plain'), H: b64('<p>html</p>') });
    const result = projectMessage(await withStoredBodies(first.gmail, both));
    expect(first.calls.map(({ id }) => id)).toEqual(['P', 'H']);
    expect(result).toMatchObject({ plaintextBody: 'plain', htmlBody: '<p>html</p>' });
    expect(result.attachments).toBeUndefined();
    expect(result.attachmentIds).toBeUndefined();

    const single = storedGmail({ P: b64('only') });
    const message = { id: 'M2', payload: stored('text/plain', 'P') };
    const read = await withStoredBodies(single.gmail, message);
    expect(single.calls).toEqual([{ userId: 'me', messageId: 'M2', id: 'P' }]);
    expect(read.payload?.body).toEqual({ attachmentId: null, size: 1_060_393, data: b64('only') });
    expect(projectMessage(read).plaintextBody).toBe('only');
  });

  it('returns a message with no stored body as is, with no request', async () => {
    const gmail = {} as gmail_v1.Gmail;
    for (const message of [
      { id: 'M1' },
      { id: 'M1', payload: { mimeType: 'text/plain', body: { data: b64('inline') } } },
      { id: 'M1', payload: { mimeType: 'text/plain', body: { size: 0 } } },
      { id: 'M1', payload: { mimeType: 'multipart/mixed', parts: [pdf] } },
    ]) {
      expect(await withStoredBodies(gmail, message)).toBe(message);
    }
  });

  it('leaves stored files alone, whatever their type', async () => {
    const disposition = [{ name: 'Content-Disposition', value: ' Attachment; filename=x' }];
    const message = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          { ...stored('text/plain', 'NAMED'), filename: 'notes.txt' },
          { ...stored('text/html', 'DISPOSED'), headers: disposition },
          // A whole message held apart: the text parts inside are not this message's body.
          {
            mimeType: 'message/rfc822',
            body: { attachmentId: 'WHOLE' },
            parts: [stored('text/plain', 'INNER')],
          },
          { mimeType: 'multipart/mixed', filename: 'x.eml', parts: [stored('text/html', 'IN')] },
        ],
      },
    };
    expect(await withStoredBodies({} as gmail_v1.Gmail, message)).toBe(message);
    expect(projectMessage(message).attachmentIds).toEqual([
      'NAMED',
      'DISPOSED',
      'WHOLE',
      'INNER',
      'IN',
    ]);
  });

  it('reads only the part that is the body', async () => {
    const inlineFirst = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          { mimeType: 'text/html', body: { data: b64('<p>body</p>') } },
          stored('text/html', 'LATER'),
        ],
      },
    };
    expect(await withStoredBodies({} as gmail_v1.Gmail, inlineFirst)).toBe(inlineFirst);

    const storedFirst = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [stored('text/html', 'FIRST'), stored('text/html', 'SECOND')],
      },
    };
    const { gmail, calls } = storedGmail({ FIRST: b64('<p>first</p>') });
    const result = projectMessage(await withStoredBodies(gmail, storedFirst));
    expect(calls.map(({ id }) => id)).toEqual(['FIRST']);
    expect(result.htmlBody).toBe('<p>first</p>');
    expect(result.attachmentIds).toEqual(['SECOND']);
  });

  it('reads a stored body ahead of text that is a file only by its disposition', async () => {
    const disposed = {
      mimeType: 'text/plain',
      filename: '',
      headers: [{ name: 'Content-Disposition', value: 'attachment' }],
      body: { data: b64('FILE') },
    };
    const message = {
      id: 'M1',
      payload: { mimeType: 'multipart/mixed', parts: [disposed, stored('text/plain', 'BODY')] },
    };
    // Unread, the stored body is listed by id and the text in place stands in for it.
    expect(projectMessage(message)).toMatchObject({
      plaintextBody: 'FILE',
      attachmentIds: ['BODY'],
    });

    const { gmail, calls } = storedGmail({ BODY: b64('REAL BODY') });
    const read = await withStoredBodies(gmail, message);
    expect(calls).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    const result = projectMessage(read);
    expect(result.plaintextBody).toBe('REAL BODY');
    expect(result.attachments).toBeUndefined();
    expect(result.attachmentIds).toBeUndefined();
    expect(projectDraft({ id: 'D1', message: read }).plaintextBody).toBe('REAL BODY');
  });

  it('reads a stored body ahead of a sibling that carries the disposition itself, inside a part that carries it', async () => {
    const headers = [{ name: 'Content-Disposition', value: 'attachment' }];
    const own = { mimeType: 'text/plain', filename: '', headers, body: { data: b64('INNER') } };
    const message = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          {
            mimeType: 'multipart/mixed',
            filename: '',
            headers,
            parts: [own, stored('text/plain', 'BODY')],
          },
        ],
      },
    };
    // Unread, the stored body is listed by id and the text in place stands in for it.
    expect(projectMessage(message)).toMatchObject({
      plaintextBody: 'INNER',
      attachmentIds: ['BODY'],
    });

    const { gmail, calls } = storedGmail({ BODY: b64('REAL BODY') });
    const { message: read, holders } = await readStoredBodies(gmail, message);
    expect(calls).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    const result = projectMessage(read);
    expect(result.plaintextBody).toBe('REAL BODY');
    expect(result.attachments).toBeUndefined();
    expect(result.attachmentIds).toBeUndefined();
    expect(projectDraft({ id: 'D1', message: read }).plaintextBody).toBe('REAL BODY');
    expect(holders.has(own)).toBe(false);
    expect(holders.size).toBe(3);
  });

  it('reads a stored body behind text in place that carries or inherits the disposition', async () => {
    const headers = [{ name: 'Content-Disposition', value: 'attachment' }];
    const inline = { mimeType: 'text/plain', filename: '', body: { data: b64('INLINE') } };
    const inside = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          {
            mimeType: 'multipart/mixed',
            filename: '',
            headers,
            parts: [inline, stored('text/plain', 'BODY')],
          },
        ],
      },
    };
    // Unread, the stored body is listed by id and the text in place stands in for it.
    expect(projectMessage(inside)).toMatchObject({
      plaintextBody: 'INLINE',
      attachmentIds: ['BODY'],
    });

    const first = storedGmail({ BODY: b64('REAL BODY') });
    const { message: read, holders } = await readStoredBodies(first.gmail, inside);
    expect(first.calls).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    const [container] = read.payload?.parts ?? [];
    const body = container?.parts?.[1];
    expect(body?.body).toEqual({ attachmentId: null, size: 1_060_393, data: b64('REAL BODY') });
    // Projected as is, the text in place is still the body, and the read part is not listed.
    expect(projectMessage(read).plaintextBody).toBe('INLINE');
    expect(projectMessage(read).attachmentIds).toBeUndefined();
    // The text in place is not a holder, so a tool that strips it keeps the stored body alone.
    expect(container?.parts?.[0]).toBe(inline);
    expect(holders.has(inline)).toBe(false);
    expect(holders.size).toBe(3);
    for (const holder of [body, container, read.payload]) {
      expect(holder && holders.has(holder)).toBe(true);
    }

    // The same holds for text that carries the disposition itself, at the top level.
    const beside = {
      id: 'M2',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          { ...inline, headers },
          { mimeType: 'multipart/mixed', headers, parts: [stored('text/plain', 'BODY')] },
        ],
      },
    };
    const second = storedGmail({ BODY: b64('REAL BODY') });
    await readStoredBodies(second.gmail, beside);
    expect(second.calls).toEqual([{ userId: 'me', messageId: 'M2', id: 'BODY' }]);

    // A genuine body in place still settles its type ahead of the stored part.
    const genuine = {
      id: 'M3',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [...inside.payload.parts, { mimeType: 'text/plain', body: { data: b64('OUTER') } }],
      },
    };
    expect((await readStoredBodies({} as gmail_v1.Gmail, genuine)).message).toBe(genuine);
  });

  it('reads a stored fallback body only when the message has no genuine body', async () => {
    const container = {
      mimeType: 'multipart/mixed',
      headers: [{ name: 'Content-Disposition', value: 'attachment' }],
      parts: [stored('text/html', 'INNER')],
    };
    const alone = { id: 'M1', payload: { mimeType: 'multipart/mixed', parts: [container] } };
    const { gmail, calls } = storedGmail({ INNER: b64('<p>inner</p>') });
    const result = projectMessage(await withStoredBodies(gmail, alone));
    expect(calls.map(({ id }) => id)).toEqual(['INNER']);
    expect(result.htmlBody).toBe('<p>inner</p>');
    expect(result.attachmentIds).toBeUndefined();

    const behind = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [container, { mimeType: 'text/html', body: { data: b64('<p>body</p>') } }],
      },
    };
    expect(await withStoredBodies({} as gmail_v1.Gmail, behind)).toBe(behind);
    expect(projectMessage(behind)).toMatchObject({
      htmlBody: '<p>body</p>',
      attachmentIds: ['INNER'],
    });
  });

  it('names the parts that hold a read body: the part and every part around it', async () => {
    const sibling = { mimeType: 'text/html', body: { data: b64('<p>inner</p>') } };
    const message = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          {
            mimeType: 'multipart/mixed',
            headers: [{ name: 'Content-Disposition', value: 'attachment' }],
            parts: [sibling, stored('text/plain', 'BODY')],
          },
          { mimeType: 'multipart/mixed', parts: [pdf] },
        ],
      },
    };
    const { gmail, calls } = storedGmail({ BODY: b64('REAL BODY') });
    const { message: read, holders } = await readStoredBodies(gmail, message);
    expect(calls.map(({ id }) => id)).toEqual(['BODY']);
    const [container, beside] = read.payload?.parts ?? [];
    const body = container?.parts?.[1];
    expect(body?.body).toEqual({ attachmentId: null, size: 1_060_393, data: b64('REAL BODY') });
    expect(holders.size).toBe(3);
    for (const holder of [body, container, read.payload]) {
      expect(holder && holders.has(holder)).toBe(true);
    }
    expect(container?.parts?.[0]).toBe(sibling);
    expect(holders.has(sibling)).toBe(false);
    expect(beside && holders.has(beside)).toBe(false);

    const unstored = { id: 'M1', payload: { mimeType: 'multipart/mixed', parts: [sibling, pdf] } };
    const none = await readStoredBodies({} as gmail_v1.Gmail, unstored);
    expect(none.message).toBe(unstored);
    expect(none.holders.size).toBe(0);
  });

  it('puts the stored body ahead of a text file with inline data that precedes it', async () => {
    const message = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          { mimeType: 'text/plain', filename: 'notes.txt', body: { data: b64('FILE') } },
          stored('text/plain', 'BODY'),
        ],
      },
    };
    const { gmail, calls } = storedGmail({ BODY: b64('REAL BODY') });
    const read = await withStoredBodies(gmail, message);
    expect(calls).toEqual([{ userId: 'me', messageId: 'M1', id: 'BODY' }]);
    const result = projectMessage(read);
    expect(result.plaintextBody).toBe('REAL BODY');
    expect(result.attachments).toEqual([{ filename: 'notes.txt', mimeType: 'text/plain' }]);
    expect(result.attachmentIds).toBeUndefined();
    expect(projectDraft({ id: 'D1', message: read }).plaintextBody).toBe('REAL BODY');
  });

  it('bounds the walk and the rebuild on a pathologically deep tree', async () => {
    const chain = (leaf: gmail_v1.Schema$MessagePart) => {
      let node = leaf;
      for (let i = 0; i < 150; i++) {
        node = { mimeType: 'multipart/mixed', parts: [node] };
      }
      return node;
    };
    const deepOnly = { id: 'M1', payload: chain(stored('text/plain', 'DEEP')) };
    expect(await withStoredBodies({} as gmail_v1.Gmail, deepOnly)).toBe(deepOnly);

    const deepLeaf = { mimeType: 'text/html', body: { data: b64('<p>deep</p>') } };
    const mixed = {
      id: 'M1',
      payload: {
        mimeType: 'multipart/mixed',
        parts: [stored('text/plain', 'P'), chain(deepLeaf)],
      },
    };
    const { gmail } = storedGmail({ P: b64('shallow') });
    const read = await withStoredBodies(gmail, mixed);
    expect(projectMessage(read).plaintextBody).toBe('shallow');
    let node = read.payload?.parts?.[1];
    while (node?.parts?.[0]) {
      node = node.parts[0];
    }
    expect(node).toBe(deepLeaf);
  });

  it('refuses a stored body over the transfer ceiling, before and after the read', async () => {
    const message = (size?: number) => ({
      id: 'M1',
      payload: { mimeType: 'text/html', body: { attachmentId: 'BIG', ...(size ? { size } : {}) } },
    });
    const refusal = `Message body is ${MAX_DOWNLOAD_BYTES + 1} bytes; this server caps body reads at`;
    const unread = storedGmail({});
    await expect(withStoredBodies(unread.gmail, message(MAX_DOWNLOAD_BYTES + 1))).rejects.toThrow(
      refusal,
    );
    expect(unread.calls).toEqual([]);

    const oversize = Buffer.alloc(MAX_DOWNLOAD_BYTES + 1).toString('base64url');
    const arrived = storedGmail({ BIG: oversize });
    await expect(withStoredBodies(arrived.gmail, message())).rejects.toThrow(refusal);
    expect(arrived.calls).toHaveLength(1);
  });

  it('fails when Gmail returns no content for a stored body', async () => {
    const { gmail } = storedGmail({});
    const message = { id: 'M1', payload: stored('text/plain', 'GONE') };
    await expect(withStoredBodies(gmail, message)).rejects.toThrow(
      'Missing stored message body content.',
    );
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
