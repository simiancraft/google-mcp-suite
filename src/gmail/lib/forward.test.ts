import { describe, expect, it } from 'bun:test';
import { buildForwardBytes } from './forward.js';

const part = (mimeType: string, text: string) => ({
  mimeType,
  body: { data: Buffer.from(text).toString('base64url') },
});
const args = {
  from: 'me@example.com',
  to: ['new@example.com'],
  cc: ['copy@example.com'],
  bcc: ['blind@example.com'],
  original: {
    payload: {
      headers: [
        { name: 'Subject', value: 'Agenda' },
        { name: 'From', value: 'Writer <writer@example.com>' },
        { name: 'Bcc', value: 'private@example.com' },
      ],
      parts: [part('text/plain', 'original = café')],
    },
  },
};

function decode(message: string, type: 'plain' | 'html') {
  const boundary = message.match(/boundary=([^\r\n]+)/)?.[1];
  const encoded = message
    .split(`--${boundary}`)
    .find((chunk) => chunk.includes(`Content-Type: text/${type};`))
    ?.split('\r\n\r\n')
    .slice(1)
    .join('\r\n\r\n');
  if (encoded === undefined) {
    throw new Error(`Missing text/${type} part`);
  }
  const bytes = encoded
    .replace(/=\r\n/g, '')
    .replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
  return Buffer.from(bytes, 'latin1').toString();
}

describe('buildForwardBytes', () => {
  it('forwards the original without a comment to the new recipients', () => {
    const message = buildForwardBytes(args).toString();
    expect(message).toContain('To: <new@example.com>');
    expect(message).toContain('Cc: <copy@example.com>');
    expect(message).toContain('Bcc: <blind@example.com>');
    const subject = message.match(/Subject: =\?utf-8\?B\?([^?]+)\?=/i)?.[1];
    expect(Buffer.from(subject ?? '', 'base64').toString()).toBe('Fwd: Agenda');
    expect(message).not.toContain('private@example.com');
    for (const type of ['plain', 'html'] as const) {
      const body = decode(message, type);
      expect(body).toContain('original = café');
      expect(body).not.toContain('comment-marker');
      expect(body).toContain('writer@example.com');
    }
  });

  it('prepends plain comments and escapes them in the HTML alternative', () => {
    const message = buildForwardBytes({ ...args, forwardText: '<comment-marker>' }).toString();
    expect(decode(message, 'plain')).toMatch(/^<comment-marker>.*original = café/s);
    expect(decode(message, 'html')).toMatch(/&lt;comment-marker&gt;.*original = café/s);
  });

  it('keeps distinct plain and rich comments with their original alternatives', () => {
    const message = buildForwardBytes({
      ...args,
      original: {
        payload: { parts: [...args.original.payload.parts, part('text/html', '<b>original</b>')] },
      },
      forwardText: 'plain-comment',
      htmlBody: '<p>rich-comment</p>',
    }).toString();
    expect(decode(message, 'plain')).toMatch(/^plain-comment.*original = café/s);
    expect(decode(message, 'html')).toMatch(/^<p>rich-comment<\/p>.*<b>original<\/b>/s);
  });

  it('prepends the plain comment to an HTML-only original when htmlBody is empty', () => {
    const message = buildForwardBytes({
      ...args,
      original: { payload: part('text/html', '<b>original</b>') },
      forwardText: 'comment-marker',
      htmlBody: '',
    }).toString();
    expect(decode(message, 'html')).toMatch(/comment-marker.*<b>original<\/b>/s);
  });

  it('keeps HTML-only content without emitting an incomplete plain alternative', () => {
    const message = buildForwardBytes({
      ...args,
      original: { payload: part('text/html', '<b>original</b>') },
      htmlBody: '<p>rich-comment</p>',
    }).toString();
    expect(message).not.toContain('Content-Type: text/plain');
    expect(decode(message, 'html')).toMatch(/^<p>rich-comment<\/p>.*<b>original<\/b>/s);
  });
});
