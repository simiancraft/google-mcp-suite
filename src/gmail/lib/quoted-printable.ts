/**
 * Longest encoded line, soft-break `=` included (RFC 2045 §6.7 rule 5). Far
 * under RFC 5322's 998-octet limit, so no relay has a reason to rewrap a part.
 */
const MAX_ENCODED_LINE = 76;

/**
 * `=XX` for every octet, uppercase hex as RFC 2045 §6.7 rule 1 requires, laid
 * end to end: octet n's escape is the three chars at 3n.
 */
const ESCAPES = Array.from(
  { length: 256 },
  (_, octet) => `=${octet.toString(16).toUpperCase().padStart(2, '0')}`,
).join('');

function escapeOctet(octet: string): string {
  const at = 3 * octet.charCodeAt(0);
  return ESCAPES.slice(at, at + 3);
}

/**
 * Encode text as a quoted-printable body (RFC 2045 §6.7). Line breaks (CRLF,
 * CR, or LF) become CRLF hard breaks, the canonical form of text; every other
 * octet outside printable ASCII, every `=`, and a space or tab ending a line
 * is escaped; long lines are soft-broken without splitting an escape. Decoding
 * restores the UTF-8 text exactly, apart from that line-break canonicalization.
 */
export function encodeQuotedPrintable(text: string): string {
  return text
    .split(/\r\n|\r|\n/)
    .map(encodeLine)
    .join('\r\n');
}

function encodeLine(line: string): string {
  // One char per UTF-8 octet, so the escape pass and the folding count octets.
  const escaped = Buffer.from(line, 'utf8')
    .toString('latin1')
    .replace(/[^\t\x20-\x3c\x3e-\x7e]|[\t ]$/g, escapeOctet);
  const lines: string[] = [];
  let start = 0;
  while (escaped.length - start > MAX_ENCODED_LINE) {
    // Leave room for the soft-break `=`. Every `=` left in `escaped` opens a
    // three-char escape, so one at either of the last two positions would be
    // split by the break; end the line before it instead.
    let end = start + MAX_ENCODED_LINE - 1;
    if (escaped[end - 1] === '=') {
      end -= 1;
    } else if (escaped[end - 2] === '=') {
      end -= 2;
    }
    lines.push(`${escaped.slice(start, end)}=`);
    start = end;
  }
  lines.push(escaped.slice(start));
  return lines.join('\r\n');
}
