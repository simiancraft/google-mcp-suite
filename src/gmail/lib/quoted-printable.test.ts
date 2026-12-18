import { describe, expect, it } from 'bun:test';
import * as fc from 'fast-check';
import { encodeQuotedPrintable } from './quoted-printable.js';

/** A reference decoder (RFC 2045 §6.7): drop soft breaks, then unescape `=XX` octets. */
function decode(encoded: string): string {
  const octets: number[] = [];
  const unfolded = encoded.replace(/=\r\n/g, '');
  for (let i = 0; i < unfolded.length; i++) {
    if (unfolded[i] === '=') {
      octets.push(Number.parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      octets.push(unfolded.charCodeAt(i));
    }
  }
  return Buffer.from(octets).toString('utf8');
}

/** Text in canonical form: every line break CRLF. */
const canonical = (text: string) => text.replace(/\r\n|\r|\n/g, '\r\n');

describe('encodeQuotedPrintable', () => {
  it.each([
    ['', ''],
    ['plain words stay literal', 'plain words stay literal'],
    ['a=b', 'a=3Db'],
    ['trailing space ', 'trailing space=20'],
    ['trailing tab\t', 'trailing tab=09'],
    ['inner\ttab and  spaces', 'inner\ttab and  spaces'],
    ['é', '=C3=A9'],
    ['a\nb\r\nc\rd', 'a\r\nb\r\nc\r\nd'],
    ['line \nnext', 'line=20\r\nnext'],
    ['\u0000\u007f', '=00=7F'],
  ])('encodes %j as %j', (text, encoded) => {
    expect(encodeQuotedPrintable(text)).toBe(encoded);
  });

  it('soft-breaks a long line at 76 characters, counting the `=`', () => {
    const encoded = encodeQuotedPrintable('x'.repeat(200));
    expect(encoded.split('\r\n')).toEqual([
      `${'x'.repeat(75)}=`,
      `${'x'.repeat(75)}=`,
      'x'.repeat(50),
    ]);
  });

  it('keeps a 76-character line whole', () => {
    expect(encodeQuotedPrintable('x'.repeat(76))).toBe('x'.repeat(76));
  });

  it.each([
    [74, `${'x'.repeat(74)}=`, '=3D'],
    [73, `${'x'.repeat(73)}=`, '=3Dxx'],
  ])('never splits an escape across a soft break (escape at %i)', (at, firstLine, secondLine) => {
    const text = `${'x'.repeat(at)}=${'x'.repeat(76 - at - 1)}`;
    const lines = encodeQuotedPrintable(text).split('\r\n');
    expect(lines[0]).toBe(firstLine);
    expect(lines[1]?.startsWith(secondLine)).toBe(true);
    expect(decode(lines.join('\r\n'))).toBe(text);
  });

  it('round-trips any text, with every line at most 76 printable characters', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (text) => {
        const encoded = encodeQuotedPrintable(text);
        for (const line of encoded.split('\r\n')) {
          expect(line.length).toBeLessThanOrEqual(76);
          expect(line).toMatch(/^[\t\x20-\x7e]*$/);
          expect(line).not.toMatch(/[\t ]$/);
        }
        // Lone surrogates have no UTF-8 form; Buffer writes U+FFFD for them.
        const utf8 = Buffer.from(text, 'utf8').toString('utf8');
        expect(decode(encoded)).toBe(canonical(utf8));
      }),
      { numRuns: 500 },
    );
  });

  it('round-trips long single lines with escapes at every fold position', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom('a', ' ', '=', 'é', '日', '🎉', '\t'), {
          minLength: 70,
          maxLength: 400,
        }),
        (chars) => {
          const text = chars.join('');
          const encoded = encodeQuotedPrintable(text);
          for (const line of encoded.split('\r\n')) {
            expect(line.length).toBeLessThanOrEqual(76);
          }
          expect(decode(encoded)).toBe(text);
        },
      ),
      { numRuns: 500 },
    );
  });
});
