// Stub-client comparison for issue #446: which part becomes the body, and what is left listed.
//
// Usage: bun body-selection-stubs-9a124b7.ts <out.json> <checkout> <checkout> [<checkout> ...]
//
// The last checkout is the one under proof; each earlier one is compared with it. A checkout
// with uncommitted changes is labelled as such and its diff is recorded, so a mutated copy of
// a commit can be compared with a clean one.
// Each checkout must be installed (`bun install --frozen-lockfile`). The same Gmail payloads
// are handed to the handlers imported from each checkout's src/gmail/tools/, through a
// hand-rolled client that never touches the network. Every request a handler makes is recorded.
// The arguments pass through each operation's own input schema first, as the server parses them.
//
// Since #457 the handlers under src/gmail/tools/ are the ones the server serves under these
// names; src/gmail/methods/get_message, get_draft, and update_draft no longer exist.
//
// The payload shapes are built here. Whether Gmail itself returns a given shape is a separate
// question, answered (where it was answered) by the live transcript, not by this script.

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { text } from 'node:stream/consumers';

const [outArg, ...rootArgs] = process.argv.slice(2);
if (!outArg || rootArgs.length < 2) throw new Error('usage: body-selection-stubs-9a124b7.ts <out.json> <checkout> <checkout> [<checkout> ...]');
const roots = rootArgs.map((root) => resolve(root));
const rev = (root: string) =>
  execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

// biome-ignore lint/suspicious/noExplicitAny: a proof script over untyped handler results
type Any = any;

const b64 = (value: string) => Buffer.from(value).toString('base64url');
const data = (value: string) => ({ data: b64(value), size: Buffer.byteLength(value) });
const stored = (id: string, size = 1_267_948) => ({ attachmentId: id, size });
/** A part with Content-Disposition: attachment, no filename, and no attachmentId, holding `parts`. */
const container = (partId: string, parts: Any[]) => ({
  partId,
  mimeType: 'multipart/mixed',
  filename: '',
  headers: disposition('attachment'),
  body: { size: 0 },
  parts,
});
const disposition = (value: string) => [{ name: 'Content-Disposition', value }];
const HEADERS = [
  { name: 'Subject', value: 'Agenda' },
  { name: 'From', value: 'Jane <jane@example.com>' },
  { name: 'To', value: 'me@example.com' },
];

/** What attachments.get returns for each stored id. */
const STORE: Record<string, string> = {
  BODY: 'REAL BODY',
  HTMLBODY: '<p>STORED HTML BODY</p>',
  NOTES: 'NOTES FILE CONTENT',
  MSG: 'From: x\r\n\r\nINNER',
  PDF: '%PDF-1.4 FILE BYTES',
};

const shapes: { name: string; why: string; parts: Any[]; rootHeaders?: Any[]; root?: Any }[] = [
  {
    name: 'A1: a stored text/plain body, the only part beside nothing else',
    why: 'the plain acceptance case: a text part with an attachmentId, no filename, and no disposition',
    parts: [{ partId: '0', mimeType: 'text/plain', filename: '', body: stored('BODY') }],
  },
  {
    name: 'A2: the root payload itself is a stored text/html body (a single-part message)',
    why: 'what Gmail returned live for a single-part message over about 1 MB',
    parts: [],
    root: { partId: '', mimeType: 'text/html', filename: '', body: stored('HTMLBODY') },
  },
  {
    name: 'A3: multipart/alternative with a stored text/plain body and a stored text/html body',
    why: 'both bodies stored: two reads, both returned, both kept by update_draft',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/alternative',
        filename: '',
        body: { size: 0 },
        parts: [
          { partId: '0.0', mimeType: 'text/plain', filename: '', body: stored('BODY') },
          { partId: '0.1', mimeType: 'text/html', filename: '', body: stored('HTMLBODY') },
        ],
      },
    ],
  },
  {
    name: 'A4: a small text/plain body in place and nothing stored',
    why: 'a message with no stored body costs no extra request and reads as before',
    parts: [{ partId: '0', mimeType: 'text/plain', filename: '', body: data('BODY IN PLACE') }],
  },
  {
    name: 'R: named text file with inline data, then a stored text/plain body',
    why: 'the case review blocked on',
    parts: [
      { partId: '0', mimeType: 'text/plain', filename: 'notes.txt', body: data('FILE') },
      { partId: '1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
    ],
  },
  {
    name: 'E1: named text file with inline data, then a text/plain body in place',
    why: 'the same wrong body with no stored body involved',
    parts: [
      { partId: '0', mimeType: 'text/plain', filename: 'notes.txt', body: data('FILE') },
      { partId: '1', mimeType: 'text/plain', filename: '', body: data('BODY IN PLACE') },
    ],
  },
  {
    name: 'E2a: unnamed text part with Content-Disposition: attachment and inline data, then a body in place',
    why: 'a file part with no filename and no download id',
    parts: [
      {
        partId: '0',
        mimeType: 'text/plain',
        filename: '',
        headers: disposition('attachment'),
        body: data('DISPOSED TEXT'),
      },
      { partId: '1', mimeType: 'text/plain', filename: '', body: data('BODY IN PLACE') },
    ],
  },
  {
    name: 'E2b: the unnamed Content-Disposition: attachment text part is the only text in the message',
    why: 'whether that text is reachable at all',
    parts: [
      {
        partId: '0',
        mimeType: 'text/plain',
        filename: '',
        headers: disposition('attachment'),
        body: data('DISPOSED TEXT'),
      },
    ],
  },
  {
    name: 'E3: message/rfc822 held behind an attachmentId with an expanded text child, then a body in place',
    why: 'text inside a non-text part held apart',
    parts: [
      {
        partId: '0',
        mimeType: 'message/rfc822',
        filename: '',
        body: stored('MSG', 400),
        parts: [{ partId: '0.0', mimeType: 'text/plain', filename: '', body: data('INNER') }],
      },
      { partId: '1', mimeType: 'text/plain', filename: '', body: data('OUTER BODY') },
    ],
  },
  {
    name: 'C: a small text/plain body in place and a stored text/html body (what Gmail returned live for a body over about 1 MB)',
    why: 'the COVERAGE.md sentences on get_thread, list_drafts, and forward',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/alternative',
        filename: '',
        body: { size: 0 },
        parts: [
          { partId: '0.0', mimeType: 'text/plain', filename: '', body: data('SMALL PLAIN BODY') },
          { partId: '0.1', mimeType: 'text/html', filename: '', body: stored('HTMLBODY') },
        ],
      },
    ],
  },
  {
    name: 'F: a stored body beside a real stored file of the same type (text/plain notes.txt behind an attachmentId)',
    why: 'the shape Gmail returned live for a text file attachment; both checkouts should agree',
    parts: [
      {
        partId: '0',
        mimeType: 'text/plain',
        filename: 'notes.txt',
        headers: disposition('attachment; filename="notes.txt"'),
        body: stored('NOTES', 18),
      },
      { partId: '1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
    ],
  },
  {
    name: 'G: unnamed text part with Content-Disposition: attachment and inline data, then a stored text/plain body',
    why: 'disposition-only text ahead of a stored body of the same type: which one is the body, and is the stored part read',
    parts: [
      {
        partId: '0',
        mimeType: 'text/plain',
        filename: '',
        headers: disposition('attachment'),
        body: data('DISPOSED TEXT'),
      },
      { partId: '1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
    ],
  },
  {
    name: 'H1: unnamed text part with Content-Disposition: attachment held behind an attachmentId, then a body in place',
    why: 'a disposition-only text part that Gmail stores apart is a file, listed by its id',
    parts: [
      {
        partId: '0',
        mimeType: 'text/plain',
        filename: '',
        headers: disposition('attachment'),
        body: stored('NOTES', 1_268_425),
      },
      { partId: '1', mimeType: 'text/plain', filename: '', body: data('BODY IN PLACE') },
    ],
  },
  {
    name: 'H2: unnamed text part with Content-Disposition: attachment held behind an attachmentId, the only text in the message',
    why: 'the same part with no other text: no body, the text is reachable by its id',
    parts: [
      {
        partId: '0',
        mimeType: 'text/plain',
        filename: '',
        headers: disposition('attachment'),
        body: stored('NOTES', 1_268_425),
      },
    ],
  },
  {
    name: 'H3: unnamed text part with Content-Disposition: attachment held behind an attachmentId, then a stored text/plain body',
    why: 'a stored file and a stored body of the same type, neither with a filename',
    parts: [
      {
        partId: '0',
        mimeType: 'text/plain',
        filename: '',
        headers: disposition('attachment'),
        body: stored('NOTES', 1_268_425),
      },
      { partId: '1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
    ],
  },
  {
    name: 'I1: multipart/mixed with Content-Disposition: attachment, no filename, no attachmentId, holding a text child; then a body in place',
    why: 'a container that is a file only by its disposition: is it walked',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [{ partId: '0.0', mimeType: 'text/plain', filename: '', body: data('INNER') }],
      },
      { partId: '1', mimeType: 'text/plain', filename: '', body: data('OUTER BODY') },
    ],
  },
  {
    name: 'I2: message/rfc822 with Content-Disposition: attachment, no filename, no attachmentId, holding a text child; then a body in place',
    why: 'the same for an attached message that Gmail expanded in place',
    parts: [
      {
        partId: '0',
        mimeType: 'message/rfc822',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [{ partId: '0.0', mimeType: 'text/plain', filename: '', body: data('INNER') }],
      },
      { partId: '1', mimeType: 'text/plain', filename: '', body: data('OUTER BODY') },
    ],
  },
  {
    name: 'G2: a stored text/plain body, then an unnamed text part with Content-Disposition: attachment and inline data',
    why: 'the same pair as G in the other order',
    parts: [
      { partId: '0', mimeType: 'text/plain', filename: '', body: stored('BODY') },
      {
        partId: '1',
        mimeType: 'text/plain',
        filename: '',
        headers: disposition('attachment'),
        body: data('DISPOSED TEXT'),
      },
    ],
  },
  {
    name: 'G3: unnamed text/plain with Content-Disposition: attachment and inline data, then a stored text/html body',
    why: 'the fallback is per type: a stored body of the other type does not displace disposition-only text',
    parts: [
      {
        partId: '0',
        mimeType: 'text/plain',
        filename: '',
        headers: disposition('attachment'),
        body: data('DISPOSED TEXT'),
      },
      { partId: '1', mimeType: 'text/html', filename: '', body: stored('HTMLBODY') },
    ],
  },
  {
    name: 'I3: multipart/mixed with Content-Disposition: attachment, no filename, no attachmentId, holding a text child with inline data; then a stored text/plain body',
    why: 'text inside a disposed container ahead of a stored body: the inherited fallback rank',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [{ partId: '0.0', mimeType: 'text/plain', filename: '', body: data('INNER') }],
      },
      { partId: '1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
    ],
  },
  {
    name: 'I4: multipart/mixed with Content-Disposition: attachment, no filename, no attachmentId, holding a stored text child; the only text in the message',
    why: 'a stored fallback is read when the message has no genuine body of that type',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [{ partId: '0.0', mimeType: 'text/plain', filename: '', body: stored('BODY') }],
      },
    ],
  },
  // Shapes added at c038276: a stored body inside a part that the three tools' wider file
  // rule (any `attachment` disposition, with or without an id) strips.
  {
    name: 'J1: the root payload itself carries Content-Disposition: attachment and holds a stored text child, the only text',
    why: 'the part around the stored body is the root',
    rootHeaders: disposition('attachment'),
    parts: [{ partId: '0', mimeType: 'text/plain', filename: '', body: stored('BODY') }],
  },
  {
    name: 'J2: message/rfc822 with Content-Disposition: attachment, no filename, no attachmentId, holding a stored text child; the only text',
    why: 'the I4 container as an attached message expanded in place',
    parts: [
      {
        partId: '0',
        mimeType: 'message/rfc822',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [{ partId: '0.0', mimeType: 'text/plain', filename: '', body: stored('BODY') }],
      },
    ],
  },
  {
    name: 'J3: the disposed multipart/mixed holds a stored text/plain and a stored text/html child; the only text',
    why: 'both stored bodies sit inside the disposed container',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [
          { partId: '0.0', mimeType: 'text/plain', filename: '', body: stored('BODY') },
          { partId: '0.1', mimeType: 'text/html', filename: '', body: stored('HTMLBODY') },
        ],
      },
    ],
  },
  {
    name: 'J4: two nested multipart/mixed parts, each with Content-Disposition: attachment, the inner one holding a stored text child; the only text',
    why: 'every part around the stored body, up to the root, has to survive the filter',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [
          {
            partId: '0.0',
            mimeType: 'multipart/mixed',
            filename: '',
            headers: disposition('attachment'),
            body: { size: 0 },
            parts: [{ partId: '0.0.0', mimeType: 'text/plain', filename: '', body: stored('BODY') }],
          },
        ],
      },
    ],
  },
  {
    name: 'J5: multipart/mixed with a filename (bundle.bin), no attachmentId, holding a stored text child; the only text',
    why: 'a named container is a file by the shared rule: its inside is never the body, on any checkout',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: 'bundle.bin',
        body: { size: 0 },
        parts: [{ partId: '0.0', mimeType: 'text/plain', filename: '', body: stored('BODY') }],
      },
    ],
  },
  {
    name: 'J6: the disposed multipart/mixed holds a text/html child in place, a stored text/plain child, and a PDF behind an attachmentId; beside it a named text/plain file (notes.txt) with inline data',
    why: 'the shape of the new handler tests: the stored body is kept, and everything else inside or beside the container is still treated as a file by the three tools',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [
          { partId: '0.0', mimeType: 'text/html', filename: '', body: data('<p>INNER</p>') },
          { partId: '0.1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
          { partId: '0.2', mimeType: 'application/pdf', filename: 'file.pdf', body: stored('PDF', 2048) },
        ],
      },
      { partId: '1', mimeType: 'text/plain', filename: 'notes.txt', body: data('FILE') },
    ],
  },
  {
    name: 'J7: the disposed multipart/mixed holds a text/plain child in place, then a stored text/plain child; the only text',
    why: 'in-place text inside the container precedes the stored part; the three tools strip that text, so the stored part must still be read (review of f2504ad, live case r)',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [
          { partId: '0.0', mimeType: 'text/plain', filename: '', body: data('INNER') },
          { partId: '0.1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
        ],
      },
    ],
  },
  {
    name: 'J8: a text/plain body in place, then the disposed multipart/mixed holding a stored text/html child',
    why: 'a stored body of one type inside the container, beside an ordinary body of the other type',
    parts: [
      { partId: '0', mimeType: 'text/plain', filename: '', body: data('OUTER BODY') },
      {
        partId: '1',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [{ partId: '1.0', mimeType: 'text/html', filename: '', body: stored('HTMLBODY') }],
      },
    ],
  },
  {
    name: 'J9: a text/plain body in place, then the disposed multipart/mixed holding a stored text/plain child',
    why: 'an ordinary body of the same type outranks the stored part inside the container, so that part is not read and stays a file',
    parts: [
      { partId: '0', mimeType: 'text/plain', filename: '', body: data('OUTER BODY') },
      {
        partId: '1',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [{ partId: '1.0', mimeType: 'text/plain', filename: '', body: stored('BODY') }],
      },
    ],
  },
  // Shapes added at 128c687: inside a disposed part, a child with a disposition of its own
  // against a sibling with none.
  {
    name: 'K1: the disposed multipart/mixed holds a text/plain child in place that carries Content-Disposition: attachment itself, then a stored text/plain child with no disposition; the only text',
    why: 'the case review blocked on at c038276: the sibling with no disposition of its own is the body, and is read',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [
          { partId: '0.0', mimeType: 'text/plain', filename: '', headers: disposition('attachment'), body: data('INNER') },
          { partId: '0.1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
        ],
      },
    ],
  },
  {
    name: 'K2: the same two children in the other order',
    why: 'the order of the two siblings does not decide',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [
          { partId: '0.0', mimeType: 'text/plain', filename: '', body: stored('BODY') },
          { partId: '0.1', mimeType: 'text/plain', filename: '', headers: disposition('attachment'), body: data('INNER') },
        ],
      },
    ],
  },
  {
    name: 'K3: the disposed multipart/mixed holds a disposed text/plain child in place, then a text/plain child in place with no disposition; the only text',
    why: 'the same preference with nothing stored',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [
          { partId: '0.0', mimeType: 'text/plain', filename: '', headers: disposition('attachment'), body: data('DISPOSED TEXT') },
          { partId: '0.1', mimeType: 'text/plain', filename: '', body: data('INNER') },
        ],
      },
    ],
  },
  {
    name: 'K4: the disposed multipart/mixed holds a nested disposed multipart/mixed with a text/plain child in place, then a stored text/plain child with no disposition; the only text',
    why: 'the sibling that carries the disposition is a container, not the text itself',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [
          {
            partId: '0.0',
            mimeType: 'multipart/mixed',
            filename: '',
            headers: disposition('attachment'),
            body: { size: 0 },
            parts: [{ partId: '0.0.0', mimeType: 'text/plain', filename: '', body: data('INNER') }],
          },
          { partId: '0.1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
        ],
      },
    ],
  },
  {
    name: 'K5: the K1 container, then a text/plain body in place outside it',
    why: 'a genuine body outside the container outranks everything inside it: nothing is read',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [
          { partId: '0.0', mimeType: 'text/plain', filename: '', headers: disposition('attachment'), body: data('INNER') },
          { partId: '0.1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
        ],
      },
      { partId: '1', mimeType: 'text/plain', filename: '', body: data('OUTER BODY') },
    ],
  },
  {
    name: 'K6: the disposed multipart/mixed holds a multipart/alternative with no disposition, which holds the K1 pair (a disposed text/plain child in place, then a stored text/plain child with no disposition); the only text',
    why: 'the K1 pair one level down: the disposition the two siblings sit under is inherited by their parent, not carried by it',
    parts: [
      {
        partId: '0',
        mimeType: 'multipart/mixed',
        filename: '',
        headers: disposition('attachment'),
        body: { size: 0 },
        parts: [
          {
            partId: '0.0',
            mimeType: 'multipart/alternative',
            filename: '',
            body: { size: 0 },
            parts: [
              { partId: '0.0.0', mimeType: 'text/plain', filename: '', headers: disposition('attachment'), body: data('INNER') },
              { partId: '0.0.1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
            ],
          },
        ],
      },
    ],
  },
  {
    name: 'N1: unnamed text/plain with Content-Disposition: attachment in place at the top level, then the disposed multipart/mixed holding a stored text/plain child; the only text',
    why: 'the text in place and the stored body are both fallbacks, in different parts',
    parts: [
      { partId: '0', mimeType: 'text/plain', filename: '', headers: disposition('attachment'), body: data('DISPOSED TEXT') },
      container('1', [{ partId: '1.0', mimeType: 'text/plain', filename: '', body: stored('BODY') }]),
    ],
  },
  {
    name: 'N2: the disposed multipart/mixed holds text/plain and text/html in place, then a stored text/plain and a stored text/html child; the only text',
    why: 'J7 for both types at once',
    parts: [
      container('0', [
        { partId: '0.0', mimeType: 'text/plain', filename: '', body: data('INNER') },
        { partId: '0.1', mimeType: 'text/html', filename: '', body: data('<p>INNER</p>') },
        { partId: '0.2', mimeType: 'text/plain', filename: '', body: stored('BODY') },
        { partId: '0.3', mimeType: 'text/html', filename: '', body: stored('HTMLBODY') },
      ]),
    ],
  },
  {
    name: 'N3: the root payload itself carries Content-Disposition: attachment and holds a text/plain child in place, then a stored text/plain child',
    why: 'J7 with the root as the disposed part',
    rootHeaders: disposition('attachment'),
    parts: [
      { partId: '0', mimeType: 'text/plain', filename: '', body: data('INNER') },
      { partId: '1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
    ],
  },
  {
    name: 'N4: the J7 container, then a text/plain body in place outside it',
    why: 'a body with no disposition and its data in place still settles its type: nothing is read',
    parts: [
      container('0', [
        { partId: '0.0', mimeType: 'text/plain', filename: '', body: data('INNER') },
        { partId: '0.1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
      ]),
      { partId: '1', mimeType: 'text/plain', filename: '', body: data('OUTER BODY') },
    ],
  },
  {
    name: 'N5: the J7 container with a second stored text/plain child after the first',
    why: 'still at most one read per type: the first stored child is the body, the second stays listed',
    parts: [
      container('0', [
        { partId: '0.0', mimeType: 'text/plain', filename: '', body: data('INNER') },
        { partId: '0.1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
        { partId: '0.2', mimeType: 'text/plain', filename: '', body: stored('NOTES') },
      ]),
    ],
  },
  {
    name: 'N6: the J7 container, the stored text/plain child reporting a size of 26 MiB',
    why: 'a stored body the head now selects is subject to the 25 MiB ceiling, where the previous head left it unread',
    parts: [
      container('0', [
        { partId: '0.0', mimeType: 'text/plain', filename: '', body: data('INNER') },
        { partId: '0.1', mimeType: 'text/plain', filename: '', body: stored('BODY', 26 * 1024 * 1024) },
      ]),
    ],
  },
  {
    name: 'N7: the disposed multipart/mixed holds a text/plain child in place, then a stored text/html child; the only text',
    why: 'the text in place and the stored body are of different types',
    parts: [
      container('0', [
        { partId: '0.0', mimeType: 'text/plain', filename: '', body: data('INNER') },
        { partId: '0.1', mimeType: 'text/html', filename: '', body: stored('HTMLBODY') },
      ]),
    ],
  },
  {
    name: 'N8: a stored text/plain body with no disposition, then the J7 container whose stored text/plain child is NOTES',
    why: 'a stored body with no disposition is taken ahead of a stored body inside a disposed part',
    parts: [
      { partId: '0', mimeType: 'text/plain', filename: '', body: stored('BODY') },
      container('1', [
        { partId: '1.0', mimeType: 'text/plain', filename: '', body: data('INNER') },
        { partId: '1.1', mimeType: 'text/plain', filename: '', body: stored('NOTES') },
      ]),
    ],
  },
  {
    name: 'N9: the J7 container with the stored text/plain child first and the text/plain child in place second',
    why: 'the order of the two children does not matter',
    parts: [
      container('0', [
        { partId: '0.0', mimeType: 'text/plain', filename: '', body: stored('BODY') },
        { partId: '0.1', mimeType: 'text/plain', filename: '', body: data('INNER') },
      ]),
    ],
  },
  {
    name: 'K7: the K3 pair one level down: the disposed multipart/mixed holds a multipart/alternative with no disposition, which holds a disposed text/plain child in place, then a text/plain child in place with no disposition; the only text',
    why: 'what the sibling order still decides one level down: which text in place the shared projection takes',
    parts: [
      container('0', [
        {
          partId: '0.0',
          mimeType: 'multipart/alternative',
          filename: '',
          body: { size: 0 },
          parts: [
            { partId: '0.0.0', mimeType: 'text/plain', filename: '', headers: disposition('attachment'), body: data('DISPOSED TEXT') },
            { partId: '0.0.1', mimeType: 'text/plain', filename: '', body: data('INNER') },
          ],
        },
      ]),
    ],
  },
  {
    name: 'K8: the disposed multipart/mixed holds a nested disposed multipart/mixed with a stored text/plain child (NOTES), then a stored text/plain child with no disposition (BODY); the only text',
    why: 'what the sibling order still decides for the three tools: which of two stored bodies inside a disposed part is read',
    parts: [
      container('0', [
        container('0.0', [{ partId: '0.0.0', mimeType: 'text/plain', filename: '', body: stored('NOTES') }]),
        { partId: '0.1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
      ]),
    ],
  },
  {
    name: 'K9: the K8 pair one level down, inside a multipart/alternative with no disposition',
    why: 'the same choice between two stored bodies, where the part around them inherits the disposition',
    parts: [
      container('0', [
        {
          partId: '0.0',
          mimeType: 'multipart/alternative',
          filename: '',
          body: { size: 0 },
          parts: [
            container('0.0.0', [{ partId: '0.0.0.0', mimeType: 'text/plain', filename: '', body: stored('NOTES') }]),
            { partId: '0.0.1', mimeType: 'text/plain', filename: '', body: stored('BODY') },
          ],
        },
      ]),
    ],
  },
];

function message(parts: Any[], rootHeaders: Any[] = [], root?: Any) {
  return {
    id: 'M1',
    threadId: 'T1',
    labelIds: ['DRAFT'],
    snippet: 'snippet',
    payload: root ? { ...root, headers: [...HEADERS, ...rootHeaders] } : {
      partId: '',
      mimeType: 'multipart/mixed',
      filename: '',
      headers: [...HEADERS, ...rootHeaders],
      body: { size: 0 },
      parts,
    },
  };
}

function client(parts: Any[], calls: string[], rootHeaders: Any[] = [], root?: Any) {
  let sent = '';
  let uploaded = '';
  const gmail = {
    users: {
      getProfile: async () => ({ data: { emailAddress: 'me@example.com' } }),
      messages: {
        get: async (params: Any) => {
          calls.push(`users.messages.get format=${params.format}`);
          return { data: message(parts, rootHeaders, root) };
        },
        attachments: {
          get: async (params: Any) => {
            calls.push(`users.messages.attachments.get messageId=${params.messageId} id=${params.id}`);
            return { data: { data: b64(STORE[params.id] ?? ''), size: 1 } };
          },
        },
        send: async (params: Any) => {
          calls.push('users.messages.send');
          sent = await text(params.media.body);
          return { data: { id: 'SENT', threadId: 'T2' } };
        },
      },
      drafts: {
        list: async () => {
          calls.push('users.drafts.list');
          return { data: { drafts: [{ id: 'D1' }] } };
        },
        get: async (params: Any) => {
          calls.push(`users.drafts.get format=${params.format}`);
          return { data: { id: 'D1', message: message(parts, rootHeaders, root) } };
        },
        update: async (params: Any) => {
          calls.push('users.drafts.update');
          uploaded = await text(params.media.body);
          return { data: { id: 'D1' } };
        },
      },
      threads: {
        get: async (params: Any) => {
          calls.push(`users.threads.get format=${params.format}`);
          return { data: { id: 'T1', messages: [message(parts, rootHeaders, root)] } };
        },
      },
    },
  };
  return { gmail, sent: () => sent, uploaded: () => uploaded };
}

const pick = (result: Any) => ({
  plaintextBody: result?.plaintextBody ?? '(absent)',
  htmlBody: result?.htmlBody ?? '(absent)',
  ...('attachments' in (result ?? {}) || 'attachmentIds' in (result ?? {})
    ? {
        attachments:
          result.attachments?.map(
            (entry: Any) =>
              `${entry.filename || '(no filename)'} ${entry.mimeType} part ${entry.partId}${entry.id ? ` id=${entry.id}` : ' (no id)'}`,
          ) ?? '(absent)',
        attachmentIds: result.attachmentIds ?? '(absent)',
      }
    : { attachments: '(the Draft shape has no attachments field)' }),
});

/** The MIME parts of an outgoing message: content type line and whether it carries a marker. */
function outgoing(raw: string) {
  const decoded = raw.replace(/=\r?\n/g, '');
  const types = [...raw.matchAll(/^Content-Type: (.+)$/gim)].map((match) =>
    match[1]?.trim().replace(/boundary=.*/, 'boundary=<random>'),
  );
  const dispositions = [...raw.matchAll(/^Content-Disposition: (.+)$/gim)].map((match) =>
    match[1]?.trim(),
  );
  const marks: Record<string, string> = {};
  // The text parts only: everything before the first base64 file part.
  const quoted = decoded.split(/Content-Transfer-Encoding: base64/)[0] ?? '';
  const present = [
    'FILE',
    'REAL BODY',
    'BODY IN PLACE',
    'DISPOSED TEXT',
    'INNER',
    'OUTER BODY',
    'SMALL PLAIN BODY',
    'STORED HTML BODY',
    'FILE BYTES',
    'NOTES FILE CONTENT',
  ].filter((mark) => quoted.includes(mark));
  marks['markers found in the quoted text'] = present.length ? present.join(', ') : '(none)';
  const files = raw
    .split(/\r?\n--[^\r\n]+/)
    .filter((segment) => /Content-Transfer-Encoding: base64/i.test(segment))
    .map((segment) => {
      const name = /filename="([^"]*)"/.exec(segment)?.[1] ?? '(no filename)';
      const encoded = segment.split(/\r?\n\r?\n/).slice(1).join('').replace(/\s+/g, '');
      return `${name}: ${JSON.stringify(Buffer.from(encoded, 'base64').toString('utf8'))}`;
    });
  return { contentTypes: types, contentDispositions: dispositions, ...marks, 'files carried, by filename and content': files };
}

/** The replacement message update_draft uploads: its headers of interest and its text. */
function replacement(raw: string) {
  const [head = '', ...rest] = raw.split(/\r?\n\r?\n/);
  const boundary = /boundary="?([^";\r\n]+)/i.exec(head)?.[1];
  const bodyText = boundary
    ? rest.join('\r\n\r\n').split(boundary).join('<random>')
    : rest.join('\r\n\r\n');
  const header = (name: string) =>
    new RegExp(`^${name}: (.+(?:\\r?\\n[ \\t].+)*)$`, 'im').exec(head)?.[1]?.replace(/boundary=.*/, 'boundary=<random>') ?? '(none)';
  const encoding = header('Content-Transfer-Encoding');
  const decode = (value: string) =>
    /base64/i.test(encoding)
      ? Buffer.from(value.replace(/\s+/g, ''), 'base64').toString('utf8')
      : /quoted-printable/i.test(encoding)
        ? value.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_m, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
        : value;
  const subject = header('Subject');
  const encoded = /^=\?utf-8\?B\?(.+)\?=$/i.exec(subject)?.[1];
  return {
    subject: encoded ? Buffer.from(encoded, 'base64').toString('utf8') : subject,
    contentType: header('Content-Type'),
    contentTransferEncoding: encoding,
    'body text, decoded': /multipart\//i.test(header('Content-Type')) ? bodyText : decode(bodyText),
  };
}

const out: Any = { issue: 446, checkouts: {}, shapes: [] };
const handlers: Record<string, Any> = {};
const short = (key: string) => `${key.slice(0, 7)}${key.slice(40)}`;
for (const root of roots) {
  // A checkout with uncommitted changes (a mutation applied for this run) is keyed apart from
  // the clean checkout of the same commit, and its diff is recorded.
  const dirty = execFileSync('git', ['-C', root, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim();
  const sha = `${rev(root)}${dirty ? ' with uncommitted changes' : ''}`;
  out.checkouts[sha] = dirty
    ? { dirty, diff: execFileSync('git', ['-C', root, 'diff', '--unified=0'], { encoding: 'utf8' }) }
    : { dirty: 'clean' };
  const load = async (name: string) => {
    const { handler } = await import(`${root}/src/gmail/tools/${name}/handler.ts`);
    const { schema } = await import(`${root}/src/gmail/tools/${name}/schema.ts`);
    return (gmail: Any, args: Any) => handler(gmail, schema.input.parse(args));
  };
  // Every one of these is in src/gmail/tools/registry.ts on both checkouts, so it is served.
  const registry = await import(`${root}/src/gmail/tools/registry.ts`);
  const served = Object.keys(registry.tools);
  out.checkouts[sha].servedFromTools = ['get_message', 'get_draft', 'update_draft', 'get_thread', 'list_drafts', 'forward'].map((name) => `${name}: ${served.includes(name) ? 'in tools/registry.ts' : 'NOT in tools/registry.ts'}`);
  handlers[sha] = {
    'get_message FULL_CONTENT': await load('get_message'),
    'get_message PLAIN_TEXT': await load('get_message'),
    'get_draft FULL_CONTENT': await load('get_draft'),
    'get_draft PLAIN_TEXT': await load('get_draft'),
    'update_draft with only `subject`': await load('update_draft'),
    'get_thread FULL_CONTENT': await load('get_thread'),
    'list_drafts DRAFT_VIEW_FULL': await load('list_drafts'),
    'forward': await load('forward'),
  };
}

const ARGS: Record<string, Any> = {
  'get_message FULL_CONTENT': { messageId: 'M1', messageFormat: 'FULL_CONTENT' },
  'get_message PLAIN_TEXT': { messageId: 'M1', messageFormat: 'PLAIN_TEXT' },
  'get_draft FULL_CONTENT': { draftId: 'D1', messageFormat: 'FULL_CONTENT' },
  'get_draft PLAIN_TEXT': { draftId: 'D1', messageFormat: 'PLAIN_TEXT' },
  'update_draft with only `subject`': { draftId: 'D1', subject: 'Renamed' },
  'get_thread FULL_CONTENT': { threadId: 'T1', messageFormat: 'FULL_CONTENT' },
  'list_drafts DRAFT_VIEW_FULL': { view: 'DRAFT_VIEW_FULL' },
  'forward': { messageId: 'M1', to: ['new@example.com'] },
};

for (const shape of shapes) {
  const entry: Any = {
    shape: shape.name,
    why: shape.why,
    ...(shape.rootHeaders ? { rootHeaders: shape.rootHeaders } : {}),
    ...(shape.root ? { root: shape.root } : {}),
    parts: JSON.parse(
      JSON.stringify(shape.parts, (key, value) =>
        key === 'data' && typeof value === 'string' ? `base64url(${JSON.stringify(Buffer.from(value, 'base64url').toString('utf8'))})` : value,
      ),
    ),
    results: {},
  };
  for (const [sha, set] of Object.entries(handlers)) {
    const perSha: Any = {};
    for (const [name, handler] of Object.entries(set as Record<string, Any>)) {
      const calls: string[] = [];
      const { gmail, sent, uploaded } = client(shape.parts, calls, shape.rootHeaders, shape.root);
      let result: Any;
      try {
        result = await handler(gmail, ARGS[name]);
      } catch (error) {
        perSha[name] = { error: String((error as Error).message), requests: calls };
        continue;
      }
      if (name.startsWith('forward')) {
        perSha[name] = { requests: calls, 'message handed to users.messages.send': outgoing(sent()) };
      } else if (name.startsWith('update_draft')) {
        // The result is the read-back of the same stub draft, so it says nothing about the
        // upload; the message handed to users.drafts.update is the evidence.
        perSha[name] = { requests: calls, 'message handed to users.drafts.update': replacement(uploaded()) };
      } else if (name.startsWith('get_thread')) {
        perSha[name] = { requests: calls, ...pick(result.messages[0]) };
      } else if (name.startsWith('list_drafts')) {
        perSha[name] = { requests: calls, ...pick(result.drafts[0]) };
      } else {
        perSha[name] = { requests: calls, ...pick(result) };
      }
    }
    entry.results[sha] = perSha;
  }
  const shas = Object.keys(entry.results);
  const last = shas.at(-1) as string;
  entry.differs = Object.fromEntries(
    shas.slice(0, -1).map((sha) => [
      `${short(sha)} against ${short(last)}`,
      Object.keys(entry.results[last]).filter(
        (name) => JSON.stringify(entry.results[sha][name]) !== JSON.stringify(entry.results[last][name]),
      ),
    ]),
  );
  out.shapes.push(entry);
}

writeFileSync(outArg, `${JSON.stringify(out, null, 2)}\n`);
for (const shape of out.shapes) console.log(`${shape.shape}\n  differs: ${JSON.stringify(shape.differs)}`);
