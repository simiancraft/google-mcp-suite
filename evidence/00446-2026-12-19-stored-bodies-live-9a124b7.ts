// Live before/after pass for issue #446 (Gmail text bodies stored behind attachmentId).
//
// Usage: GOOGLE_MCP_ACCOUNT=<a test account> bun stored-bodies-live-9a124b7.ts <head checkout> <base checkout> <out.json>
//
// Both checkouts must be installed and built (`bun install --frozen-lockfile && bun run build`).
// Every operation under proof is called over MCP stdio against `node <checkout>/dist/gmail/index.js`,
// one server per checkout, so the same tools/call request is answered by the base and by the
// head. Since #457 the handlers under src/gmail/tools/ are the served ones, so nothing here is
// imported from src/ except in step L11, which counts the attachment reads the head's handlers
// make (a number the wire does not show).
//
// Gmail is also read directly (users.drafts.get, users.messages.get, and
// users.messages.attachments.get) to record the MIME tree and the stored bytes each result is
// compared with, and drafts whose exact MIME matters are stored with users.drafts.create.
//
// Pairwise: every draft and message this pass reads or changes is one it created, and each is
// permanently deleted and confirmed gone (404) before the pass ends. The account's address is
// replaced with <account> in everything written, and its label is not written at all. Run this
// against a dedicated test account only.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [headArg, baseArg, outArg] = process.argv.slice(2);
if (!headArg || !baseArg || !outArg) throw new Error('usage: live.ts <head> <base> <out.json>');
const head = resolve(headArg);
const base = resolve(baseArg);
const account = process.env['GOOGLE_MCP_ACCOUNT'];
if (!account) throw new Error('GOOGLE_MCP_ACCOUNT must name the account');

const from = (root: string, spec: string) => import(Bun.resolveSync(spec, root));
const { Client } = await from(head, '@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = await from(head, '@modelcontextprotocol/sdk/client/stdio.js');
const { gmail: gmailApi } = await from(head, '@googleapis/gmail');
const { authorizedClient } = await import(`${head}/src/auth/oauth.ts`);

// biome-ignore lint/suspicious/noExplicitAny: a proof script over untyped wire results
type Any = any;

const sha = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
const rev = (root: string) =>
  execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

const auth = await authorizedClient(account);
const gmail = gmailApi({ version: 'v1', auth });
const { data: profile } = await gmail.users.getProfile({ userId: 'me' });
const address: string = profile.emailAddress ?? '';

const runId = Date.now().toString(36);
const log: Any[] = [];
function redact(text: string): string {
  return address ? text.split(address).join('<account>') : text;
}
const record = (step: string, detail: Any) => {
  log.push({ step, ...detail });
  console.log(`\n## ${step}\n${redact(JSON.stringify(detail, null, 2))}`);
};

// ---------------------------------------------------------------- bodies

function lines(tag: string, bytes: number, wrap: (line: string) => string): string {
  const out: string[] = [];
  let size = 0;
  for (let i = 1; size < bytes; i++) {
    const line = wrap(`${tag} line ${String(i).padStart(6, '0')}: naïve café, 日本語, ✓ stored-body proof`);
    out.push(line);
    size += Buffer.byteLength(line) + 1;
  }
  return out.join('\n');
}
const bigHtml = (tag: string, bytes = 1_250_000) =>
  `<html><body>\n${lines(tag, bytes, (line) => `<p>${line}</p>`)}\n</body></html>`;
const bigPlain = (tag: string, bytes = 1_250_000) => lines(tag, bytes, (line) => line);

/** How a returned body relates to the text that was sent. */
function relation(got: string | undefined, sent: string): string {
  if (got === undefined) return 'absent';
  const crlf = sent.replace(/\r?\n/g, '\r\n');
  if (got === sent) return 'identical to the text sent';
  if (got === crlf) return 'identical to the text sent, with LF as CRLF';
  for (const [label, text] of [
    ['the text sent', sent],
    ['the text sent with LF as CRLF', crlf],
  ] as const) {
    const extra = got.slice(text.length);
    if (got.startsWith(text) && /^(\r\n)+$/.test(extra)) {
      return `${label}, plus ${extra.length / 2} trailing CRLF`;
    }
  }
  let at = 0;
  while (at < got.length && got[at] === crlf[at]) at++;
  return `DIFFERENT from the text sent (first difference at character ${at}: got ${JSON.stringify(got.slice(at, at + 40))}, sent ${JSON.stringify(crlf.slice(at, at + 40))})`;
}

/** A body value: short text verbatim, long text by length, hash, and relation to what was sent. */
const body = (text: string | undefined, sent?: string) =>
  text === undefined
    ? 'absent'
    : text.length <= 200
      ? text
      : {
          characters: text.length,
          sha256: sha(text),
          ...(sent === undefined ? {} : { comparedToSent: relation(text, sent) }),
        };

/** The parts of an operation result that this issue is about. */
function view(result: Any, sent: { plain?: string; html?: string } = {}) {
  return {
    plaintextBody: body(result?.plaintextBody, sent.plain),
    htmlBody: body(result?.htmlBody, sent.html),
    attachments:
      result?.attachments?.map((entry: Any) => ({
        filename: entry.filename || '(no filename)',
        mimeType: entry.mimeType,
        partId: entry.partId,
        id: entry.id ? `${entry.id.length} characters` : 'none',
      })) ?? 'absent',
    attachmentIds: result?.attachmentIds ? `${result.attachmentIds.length} id(s)` : 'absent',
  };
}

/** A whole result with every attachment id replaced by its length: Gmail issues a new id per read. */
const masked = (result: Any) =>
  JSON.stringify({
    ...result,
    attachments: result?.attachments?.map((item: Any) => ({
      ...item,
      id: item.id ? `${item.id.length} characters` : undefined,
    })),
    attachmentIds: result?.attachmentIds?.map((id: string) => `${id.length} characters`),
  });

/** Gmail's own MIME tree, as users.drafts.get / users.messages.get return it at format=full. */
function partTable(part: Any, out: Any[] = []): Any[] {
  if (!part) return out;
  const disposition = part.headers?.find(
    (header: Any) => header.name?.toLowerCase() === 'content-disposition',
  )?.value;
  out.push({
    partId: part.partId ?? '',
    mimeType: part.mimeType,
    filename: part.filename ?? '',
    contentDisposition: disposition?.split(';')[0] ?? 'none',
    bodySize: part.body?.size,
    data: part.body?.data ? `${part.body.data.length} base64url characters` : 'none',
    attachmentId: part.body?.attachmentId ? `${part.body.attachmentId.length} characters` : 'none',
  });
  for (const child of part.parts ?? []) partTable(child, out);
  return out;
}

// ---------------------------------------------------------------- servers

async function connect(root: string) {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [`${root}/dist/gmail/index.js`],
    env: { ...process.env, GOOGLE_MCP_ACCOUNT: account },
  });
  const client = new Client({ name: 'issue-446-proof', version: '0' });
  await client.connect(transport);
  const { tools } = await client.listTools();
  const call = async (name: string, args: Any) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 300_000 });
    if (result.isError) throw new Error(`${name}: ${result.content?.[0]?.text}`);
    return result.structuredContent;
  };
  /** A call that is allowed to fail; the failure text is the result. */
  const attempt = async (name: string, args: Any) => {
    try {
      return { ok: (await call(name, args)) as Any };
    } catch (error) {
      return { error: redact(String((error as Error).message)) };
    }
  };
  return {
    call,
    attempt,
    close: () => client.close(),
    about: {
      checkout: rev(root),
      server: client.getServerVersion(),
      toolCount: tools.length,
      servesTheseOperations: ['get_message', 'get_draft', 'update_draft', 'get_thread', 'list_drafts'].every(
        (name) => tools.some((tool: Any) => tool.name === name),
      ),
      'sha256(dist/gmail/lib/message.js)': sha(readFileSync(`${root}/dist/gmail/lib/message.js`)),
      'sha256(dist/gmail/tools/get_message/handler.js)': sha(readFileSync(`${root}/dist/gmail/tools/get_message/handler.js`)),
      'sha256(dist/gmail/tools/get_draft/handler.js)': sha(readFileSync(`${root}/dist/gmail/tools/get_draft/handler.js`)),
      'sha256(dist/gmail/tools/update_draft/handler.js)': sha(readFileSync(`${root}/dist/gmail/tools/update_draft/handler.js`)),
    },
  };
}

const HEAD = await connect(head);
const BASE = await connect(base);
const SIDES = [
  ['base', BASE],
  ['head', HEAD],
] as const;
record('L0 servers under test (MCP stdio, node dist/gmail/index.js)', {
  account: 'a dedicated test account',
  base: BASE.about,
  head: HEAD.about,
});

// ---------------------------------------------------------------- pairwise bookkeeping

const drafts: { draftId: string; messageIds: string[]; label: string }[] = [];
/** Note the draft's current message id; an update gives a draft a new message. */
async function track(draftId: string): Promise<string> {
  const { data } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'minimal' });
  const id = data.message?.id ?? '';
  const entry = drafts.find((draft) => draft.draftId === draftId);
  if (entry && id && !entry.messageIds.includes(id)) entry.messageIds.push(id);
  return id;
}
const messages: { messageId: string; label: string }[] = [];
const TO = ['proof-446@example.com'];
const subject = (label: string) => `issue-446-proof ${runId} ${label}`;

/** A draft made with create_draft (the head's server; create_draft is not changed by this branch). */
async function createDraft(label: string, args: Any) {
  const created: Any = await HEAD.call('create_draft', { to: TO, subject: subject(label), ...args });
  drafts.push({ draftId: created.id, messageIds: [], label });
  await track(created.id);
  const { data } = await gmail.users.drafts.get({ userId: 'me', id: created.id, format: 'full' });
  return { draftId: created.id as string, messageId: data.message?.id as string, raw: data };
}
/** A draft stored from whole RFC 822, so its MIME is exactly what is written here. */
async function createRawDraft(label: string, rfc822: string) {
  const { data: created } = await gmail.users.drafts.create({
    userId: 'me',
    requestBody: { message: { raw: Buffer.from(rfc822).toString('base64url') } },
  });
  const draftId = created.id ?? '';
  drafts.push({ draftId, messageIds: [], label });
  const messageId = await track(draftId);
  const { data } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
  return { draftId, messageId, raw: data };
}
/** A message stored with insert_message (never sent). insert_message is not changed by this branch. */
async function insertMessage(label: string, rfc822: string) {
  const inserted: Any = await HEAD.call('insert_message', { raw: Buffer.from(rfc822).toString('base64url') });
  const messageId: string = inserted.id;
  messages.push({ messageId, label });
  const { data } = await gmail.users.messages.get({ userId: 'me', id: messageId, format: 'full' });
  return { messageId, threadId: data.threadId as string, raw: data };
}

async function gone(kind: 'drafts' | 'messages', id: string): Promise<string> {
  try {
    await gmail.users[kind].get({ userId: 'me', id, format: 'minimal' });
    return 'STILL PRESENT';
  } catch (error) {
    return `gone (HTTP ${(error as Any).code ?? (error as Any).status})`;
  }
}

async function storedBytes(messageId: string, part: Any): Promise<string> {
  const { data } = await gmail.users.messages.attachments.get({
    userId: 'me',
    messageId,
    id: part.body.attachmentId,
  });
  return Buffer.from(data.data ?? '', 'base64url').toString('utf8');
}

function findParts(part: Any, mimeType: string, out: Any[] = []): Any[] {
  if (!part) return out;
  if (part.mimeType === mimeType && !part.filename) out.push(part);
  for (const child of part.parts ?? []) findParts(child, mimeType, out);
  return out;
}

/** The text parts of a draft as Gmail holds it now, each read back whether stored or in place. */
async function textsHeld(messageId: string, payload: Any, sent: { plain?: string; html?: string }) {
  const out: Any[] = [];
  for (const [mimeType, wanted] of [
    ['text/plain', sent.plain],
    ['text/html', sent.html],
  ] as const) {
    for (const part of findParts(payload, mimeType)) {
      const text = part.body?.attachmentId
        ? await storedBytes(messageId, part)
        : Buffer.from(part.body?.data ?? '', 'base64url').toString('utf8');
      out.push({
        partId: part.partId,
        mimeType,
        held: part.body?.attachmentId ? 'behind an attachmentId' : 'in place',
        bodySize: part.body?.size,
        text: body(text, wanted),
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- RFC 822 builders

const b64 = (value: string) => Buffer.from(value).toString('base64').replace(/.{76}/g, '$&\r\n');
const TEXT = 'Content-Type: text/plain; charset=UTF-8';
const HTML = 'Content-Type: text/html; charset=UTF-8';
const DISPOSED = 'Content-Disposition: attachment';
/** A leaf part: its headers, then its content in base64. */
const leaf = (headers: string[], content: string) =>
  [...headers, 'Content-Transfer-Encoding: base64', '', b64(content)].join('\r\n');
let boundaries = 0;
/** A multipart part: its extra headers (a disposition, or none) and its children. */
const multi = (subtype: string, headers: string[], children: string[]) => {
  const boundary = `b446x${runId}x${boundaries++}`;
  return [
    `Content-Type: multipart/${subtype}; boundary="${boundary}"`,
    ...headers,
    '',
    ...children.flatMap((entry) => [`--${boundary}`, entry]),
    `--${boundary}--`,
    '',
  ].join('\r\n');
};
/** A whole message: the envelope headers, then one root part. */
const rfc822 = (label: string, root: string) =>
  [
    'From: Proof Sender <sender-446@example.com>',
    'To: Proof Recipient <recipient-446@example.com>',
    `Subject: ${subject(label)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <issue-446-proof-${runId}-${label.replace(/\W/g, '')}-${boundaries++}@example.com>`,
    'MIME-Version: 1.0',
    root,
  ].join('\r\n');
const mixed = (label: string, parts: string[]) => rfc822(label, multi('mixed', [], parts));

// ---------------------------------------------------------------- the pass

try {
  // L1: control. A body Gmail keeps in place reads the same before and after.
  {
    const html = bigHtml('L1', 200_000);
    const { draftId, messageId, raw } = await createDraft('L1 control', { body: 'L1 small plain body', htmlBody: html });
    const rows: Any = {};
    for (const messageFormat of ['PLAIN_TEXT', 'FULL_CONTENT', 'MINIMAL', 'METADATA_ONLY']) {
      const draftBase = await BASE.call('get_draft', { draftId, messageFormat });
      const draftHead = await HEAD.call('get_draft', { draftId, messageFormat });
      const messageBase = await BASE.call('get_message', { messageId, messageFormat });
      const messageHead = await HEAD.call('get_message', { messageId, messageFormat });
      rows[messageFormat] = {
        'get_draft result is deep-equal between base and head': JSON.stringify(draftBase) === JSON.stringify(draftHead),
        'get_message result is deep-equal between base and head': masked(messageBase) === masked(messageHead),
      };
      if (messageFormat === 'FULL_CONTENT') rows[messageFormat]['get_draft (head)'] = view(draftHead, { html });
    }
    record('L1 control: a 0.2 MB HTML body, which Gmail keeps in place', {
      draftId,
      messageId,
      'Gmail users.drafts.get format=full, MIME parts': partTable(raw.message?.payload),
      ...rows,
    });
  }

  // L2: where Gmail starts storing a body apart (acceptance 1).
  {
    const rows: Any[] = [];
    for (const bytes of [500_000, 1_000_000]) {
      const { raw } = await createDraft(`L2 threshold ${bytes}`, { body: 'L2 small plain body', htmlBody: bigHtml('L2', bytes) });
      rows.push({
        htmlBytesBeforeCrlf: bytes,
        'text/html part': partTable(raw.message?.payload).find((row) => row.mimeType === 'text/html'),
      });
    }
    record('L2 threshold: 0.5 MB and 1.0 MB HTML bodies, Gmail users.drafts.get format=full', { rows });
  }

  // L3: the probe (acceptance 1) and the reads (acceptance 2 and 4).
  let l3: { draftId: string; messageId: string; threadId: string; html: string };
  {
    const html = bigHtml('L3');
    const plain = 'L3 small plain body';
    const { draftId, messageId, raw } = await createDraft('L3 stored html', { body: plain, htmlBody: html });
    l3 = { draftId, messageId, threadId: raw.message?.threadId ?? '', html };
    const { data: rawMessage } = await gmail.users.messages.get({ userId: 'me', id: messageId, format: 'full' });
    const htmlPart = findParts(raw.message?.payload, 'text/html')[0];
    const stored = htmlPart?.body?.attachmentId ? await storedBytes(messageId, htmlPart) : undefined;
    record('L3 probe: a 1.25 MB HTML body, read from Gmail directly', {
      draftId,
      messageId,
      sent: { htmlBody: body(html), body: plain },
      'Gmail users.drafts.get format=full, MIME parts': partTable(raw.message?.payload),
      'Gmail users.messages.get format=full, MIME parts': partTable(rawMessage.payload),
      'Gmail users.messages.attachments.get on the text/html part': body(stored, html),
    });
    const reads: Any = {};
    for (const messageFormat of ['FULL_CONTENT', 'PLAIN_TEXT', 'MINIMAL', 'METADATA_ONLY', 'RAW']) {
      reads[messageFormat] = {};
      for (const [side, server] of SIDES) {
        const draft = await server.attempt('get_draft', { draftId, messageFormat });
        const message = await server.attempt('get_message', { messageId, messageFormat });
        reads[messageFormat][side] = {
          get_draft: draft.error ? { error: draft.error } : view(draft.ok, { html, plain }),
          get_message: message.error ? { error: message.error } : view(message.ok, { html, plain }),
        };
      }
    }
    const defaults: Any = {};
    for (const [side, server] of SIDES) {
      defaults[side] = {
        get_draft: view(await server.call('get_draft', { draftId }), { html, plain }),
        get_message: view(await server.call('get_message', { messageId }), { html, plain }),
      };
    }
    record('L3 get_draft and get_message on that draft, the same tools/call to each server, per messageFormat', {
      ...reads,
      'messageFormat omitted (the default, PLAIN_TEXT)': defaults,
    });
  }

  // L4: the operations that do not read stored bodies, as COVERAGE.md describes them.
  {
    const out: Any = {};
    for (const [side, server] of SIDES) {
      const thread: Any = await server.call('get_thread', { threadId: l3.threadId, messageFormat: 'FULL_CONTENT' });
      const inThread = thread.messages?.find((item: Any) => item.id === l3.messageId);
      const listed: Any = await server.call('list_drafts', { view: 'DRAFT_VIEW_FULL', pageSize: 50 });
      const row = listed.drafts?.find((item: Any) => item.id === l3.draftId);
      const attachmentId: string | undefined = inThread?.attachmentIds?.[0];
      const download: Any = attachmentId
        ? await server.call('download_attachment', { messageId: l3.messageId, attachmentId })
        : undefined;
      const bytes = download?.data ? Buffer.from(download.data, 'base64url') : undefined;
      out[side] = {
        'get_thread FULL_CONTENT, this message': inThread ? view(inThread, { html: l3.html }) : 'not found',
        'list_drafts DRAFT_VIEW_FULL, this draft': row ? view(row, { html: l3.html }) : 'not in the first 50 drafts',
        'download_attachment with the id get_thread lists': bytes
          ? { bytes: bytes.length, text: body(bytes.toString('utf8'), l3.html) }
          : 'no id listed',
      };
    }
    record('L4 get_thread, list_drafts, and download_attachment on the L3 draft', out);
  }

  // L5: a message that is not a draft (stored with insert_message, never sent).
  {
    const html = bigHtml('L5').replace(/\n/g, '\r\n');
    const { messageId, raw } = await insertMessage('L5 inserted message', rfc822('L5 inserted message', leaf([HTML], html)));
    const out: Any = {};
    for (const [side, server] of SIDES) {
      out[side] = {
        'get_message FULL_CONTENT': view(await server.call('get_message', { messageId, messageFormat: 'FULL_CONTENT' }), { html }),
        'get_message PLAIN_TEXT': view(await server.call('get_message', { messageId, messageFormat: 'PLAIN_TEXT' })),
      };
    }
    record('L5 a non-draft message: single-part 1.25 MB text/html stored with insert_message', {
      messageId,
      labelIds: raw.labelIds ?? [],
      'Gmail users.messages.get format=full, MIME parts': partTable(raw.payload),
      ...out,
    });
  }

  // L6: update_draft with neither body nor htmlBody (acceptance 3), over the wire. One draft
  // per server, because the call replaces the draft.
  {
    const variants: { key: string; args: (tag: string) => Any; sent: (tag: string) => { plain?: string; html?: string } }[] = [
      {
        key: 'a small plain body and a stored 1.25 MB HTML body',
        args: (tag) => ({ body: `${tag} small plain body`, htmlBody: bigHtml(tag) }),
        sent: (tag) => ({ plain: `${tag} small plain body`, html: bigHtml(tag) }),
      },
      {
        key: 'a 1.25 MB plain body (create_draft derives the HTML alternative, so both are stored)',
        args: (tag) => ({ body: bigPlain(tag) }),
        sent: (tag) => ({ plain: bigPlain(tag) }),
      },
    ];
    const out: Any = {};
    let n = 0;
    for (const variant of variants) {
      out[variant.key] = {};
      for (const [side, server] of SIDES) {
        const tag = `L6v${n}${side}`;
        const sent = variant.sent(tag);
        const { draftId, messageId: before, raw } = await createDraft(`${tag} keep`, variant.args(tag));
        const args = { draftId, subject: subject(`${tag} renamed`) };
        const updated = await server.attempt('update_draft', args);
        const { data: after } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
        const messageIdAfter = await track(draftId);
        // A second pass through the same keep path, to see what repeats.
        const again = await server.attempt('update_draft', { draftId, subject: subject(`${tag} renamed twice`) });
        const { data: afterAgain } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
        const messageIdAgain = await track(draftId);
        out[variant.key][side] = {
          draftId,
          'Gmail users.drafts.get format=full as created, MIME parts': partTable(raw.message?.payload),
          request: { name: 'update_draft', arguments: { draftId: '<this draft>', subject: args.subject } },
          result: updated.error ? { error: updated.error } : { subject: updated.ok.subject, ...view(updated.ok, sent) },
          messageIdChanged: before !== messageIdAfter,
          'Gmail users.drafts.get format=full afterwards, MIME parts': partTable(after.message?.payload),
          'text parts Gmail holds afterwards': await textsHeld(messageIdAfter, after.message?.payload, sent),
          'the same call a second time, result': again.error ? { error: again.error } : { subject: again.ok.subject, ...view(again.ok, sent) },
          'text parts Gmail holds after the second call': await textsHeld(messageIdAgain, afterAgain.message?.payload, sent),
        };
      }
      n++;
    }
    record('L6 update_draft with only `subject` on a draft with a stored body, one draft per server', out);
  }

  // L6b: the same double pass on a draft whose bodies are small and in place, to tell what the
  // keep path does to any body apart from what this change does.
  {
    const out: Any = {};
    for (const [side, server] of SIDES) {
      const sent = { plain: `L6b ${side} plain`, html: `<p>L6b ${side} html</p>` };
      const { draftId } = await createDraft(`L6b ${side} small`, { body: sent.plain, htmlBody: sent.html });
      const lengths: Any[] = [];
      for (const pass of [1, 2]) {
        const updated: Any = await server.call('update_draft', { draftId, subject: subject(`L6b ${side} pass ${pass}`) });
        await track(draftId);
        lengths.push({ pass, plaintextBody: JSON.stringify(updated.plaintextBody), htmlBody: JSON.stringify(updated.htmlBody) });
      }
      out[side] = lengths;
    }
    record('L6b update_draft with only `subject`, twice, on a draft with two small bodies in place', out);
  }

  // L7: update_draft that replaces the body with a large one: the read-back in its result.
  {
    const out: Any = {};
    for (const [side, server] of SIDES) {
      const plain = bigPlain(`L7${side}`);
      const { draftId } = await createDraft(`L7 ${side} replace`, { body: 'L7 small body to be replaced' });
      const updated = await server.attempt('update_draft', { draftId, body: plain });
      const { data: after } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
      await track(draftId);
      out[side] = {
        request: { name: 'update_draft', arguments: { draftId: '<this draft>', body: '<1.25 MB of plain text>' } },
        result: updated.error ? { error: updated.error } : view(updated.ok, { plain }),
        'Gmail users.drafts.get format=full afterwards, MIME parts': partTable(after.message?.payload),
      };
    }
    record('L7 update_draft replacing the body with 1.25 MB of plain text, one draft per server', out);
  }

  // L8: a stored body beside real files.
  {
    const html = bigHtml('L8');
    const notes = bigPlain('L8 notes file', 1_100_000);
    const { messageId, raw } = await createDraft('L8 stored html beside files', {
      body: 'L8 small plain body',
      htmlBody: html,
      attachments: [
        { filename: 'notes.txt', mimeType: 'text/plain', content: Buffer.from(notes).toString('base64') },
        { filename: 'page.html', mimeType: 'text/html', content: Buffer.from('<p>L8 page file</p>').toString('base64') },
      ],
    });
    const out: Any = {};
    for (const [side, server] of SIDES) {
      out[side] = view(await server.call('get_message', { messageId, messageFormat: 'FULL_CONTENT' }), { html });
    }
    record('L8 a stored HTML body beside a 1.1 MB notes.txt and a small page.html, get_message FULL_CONTENT', {
      'Gmail users.drafts.get format=full, MIME parts': partTable(raw.message?.payload),
      ...out,
    });
  }

  // L9: which part is the body. Each message is whole RFC 822 stored with insert_message (never
  // sent), so the part order and headers are exactly the ones written here.
  const bigBody = bigPlain('L9 body').replace(/\n/g, '\r\n');
  const bigDisposed = bigPlain('L9 disposed').replace(/\n/g, '\r\n');
  const nested = [
    'From: Inner Sender <inner-446@example.com>',
    'To: Inner Recipient <inner-recipient-446@example.com>',
    'Subject: L9 inner message',
    'MIME-Version: 1.0',
    TEXT,
    '',
    'L9 INNER MESSAGE TEXT',
    '',
  ].join('\r\n');
  type Shape = { key: string; describes: string; root: (tag: string) => string; sentBody?: string };
  const shapes: Shape[] = [
    {
      key: 'a',
      describes: 'text/plain notes.txt (Content-Disposition: attachment; filename) ahead of a 1.25 MB text/plain body',
      root: (tag) => multi('mixed', [], [leaf([`${TEXT}; name="notes.txt"`, `${DISPOSED}; filename="notes.txt"`], `${tag} NOTES FILE TEXT`), leaf([TEXT], bigBody)]),
      sentBody: bigBody,
    },
    {
      key: 'b',
      describes: 'text/plain notes.txt (Content-Disposition: attachment; filename) ahead of a small text/plain body',
      root: (tag) => multi('mixed', [], [leaf([`${TEXT}; name="notes.txt"`, `${DISPOSED}; filename="notes.txt"`], `${tag} NOTES FILE TEXT`), leaf([TEXT], `${tag} BODY TEXT`)]),
    },
    {
      key: 'c',
      describes: 'text/plain with Content-Disposition: attachment and no filename, ahead of a small text/plain body',
      root: (tag) => multi('mixed', [], [leaf([TEXT, DISPOSED], `${tag} DISPOSED TEXT`), leaf([TEXT], `${tag} BODY TEXT`)]),
    },
    {
      key: 'd',
      describes: 'text/plain with Content-Disposition: attachment and no filename, the only text in the message',
      root: (tag) => multi('mixed', [], [leaf([TEXT, DISPOSED], `${tag} DISPOSED TEXT`)]),
    },
    {
      key: 'g',
      describes: 'message/rfc822 with no filename and no disposition, ahead of a small text/plain body',
      root: (tag) => multi('mixed', [], [['Content-Type: message/rfc822', '', nested].join('\r\n'), leaf([TEXT], `${tag} OUTER BODY TEXT`)]),
    },
    {
      key: 'h',
      describes: 'message/rfc822 forwarded.eml (Content-Disposition: attachment; filename) ahead of a small text/plain body',
      root: (tag) => multi('mixed', [], [['Content-Type: message/rfc822; name="forwarded.eml"', `${DISPOSED}; filename="forwarded.eml"`, '', nested].join('\r\n'), leaf([TEXT], `${tag} OUTER BODY TEXT`)]),
    },
    {
      key: 'i',
      describes: 'text/plain with Content-Disposition: attachment and no filename (small), ahead of a 1.25 MB text/plain body',
      root: (tag) => multi('mixed', [], [leaf([TEXT, DISPOSED], `${tag} DISPOSED TEXT`), leaf([TEXT], bigBody)]),
      sentBody: bigBody,
    },
    {
      key: 'j',
      describes: 'a 1.25 MB text/plain with Content-Disposition: attachment and no filename, the only text in the message',
      root: () => multi('mixed', [], [leaf([TEXT, DISPOSED], bigDisposed)]),
      sentBody: bigDisposed,
    },
    {
      key: 'k',
      describes: 'a 1.25 MB text/plain with Content-Disposition: attachment and no filename, ahead of a small text/plain body',
      root: (tag) => multi('mixed', [], [leaf([TEXT, DISPOSED], bigDisposed), leaf([TEXT], `${tag} BODY TEXT`)]),
      sentBody: bigDisposed,
    },
    {
      key: 'n',
      describes: 'a nested multipart/mixed with Content-Disposition: attachment and no filename, holding one small text/plain part, ahead of a small text/plain body',
      root: (tag) => multi('mixed', [], [multi('mixed', [DISPOSED], [leaf([TEXT], `${tag} INNER PART TEXT`)]), leaf([TEXT], `${tag} OUTER BODY TEXT`)]),
    },
    {
      key: 'p',
      describes: 'a nested multipart/mixed with Content-Disposition: attachment and no filename, holding one 1.25 MB text/plain part; no other text',
      root: () => multi('mixed', [], [multi('mixed', [DISPOSED], [leaf([TEXT], bigBody)])]),
      sentBody: bigBody,
    },
    {
      key: 'q',
      describes: 'that disposed multipart/mixed holding a small text/html part and then the 1.25 MB text/plain part; beside it notes.txt (Content-Disposition: attachment; filename)',
      root: (tag) =>
        multi('mixed', [], [
          multi('mixed', [DISPOSED], [leaf([HTML], `<p>${tag} INNER HTML</p>`), leaf([TEXT], bigBody)]),
          leaf([`${TEXT}; name="notes.txt"`, `${DISPOSED}; filename="notes.txt"`], `${tag} NOTES FILE TEXT`),
        ]),
      sentBody: bigBody,
    },
    {
      key: 'r',
      describes: 'that disposed multipart/mixed holding a small text/plain part with no disposition of its own, then the 1.25 MB text/plain part; no other text',
      root: (tag) => multi('mixed', [], [multi('mixed', [DISPOSED], [leaf([TEXT], `${tag} INNER PART TEXT`), leaf([TEXT], bigBody)])]),
      sentBody: bigBody,
    },
    {
      key: 's',
      describes: 'that disposed multipart/mixed holding a small text/plain part that carries Content-Disposition: attachment itself, then the 1.25 MB text/plain part with no disposition; no other text',
      root: (tag) => multi('mixed', [], [multi('mixed', [DISPOSED], [leaf([TEXT, DISPOSED], `${tag} INNER DISPOSED TEXT`), leaf([TEXT], bigBody)])]),
      sentBody: bigBody,
    },
    {
      key: 't',
      describes: 'the pair of s one level down: the disposed multipart/mixed holds a multipart/mixed with no disposition, which holds the small disposed text/plain part and then the 1.25 MB text/plain part',
      root: (tag) =>
        multi('mixed', [], [
          multi('mixed', [DISPOSED], [multi('mixed', [], [leaf([TEXT, DISPOSED], `${tag} INNER DISPOSED TEXT`), leaf([TEXT], bigBody)])]),
        ]),
      sentBody: bigBody,
    },
    {
      key: 'u',
      describes: 'a small text/plain with Content-Disposition: attachment and no filename at the top level, then the disposed multipart/mixed holding only the 1.25 MB text/plain part; no other text',
      root: (tag) => multi('mixed', [], [leaf([TEXT, DISPOSED], `${tag} DISPOSED TEXT`), multi('mixed', [DISPOSED], [leaf([TEXT], bigBody)])]),
      sentBody: bigBody,
    },
    {
      key: 'v',
      describes: 'the disposed multipart/mixed of r (small text/plain in place, then the 1.25 MB text/plain part), then a small text/plain body outside it with no disposition',
      root: (tag) =>
        multi('mixed', [], [
          multi('mixed', [DISPOSED], [leaf([TEXT], `${tag} INNER PART TEXT`), leaf([TEXT], bigBody)]),
          leaf([TEXT], `${tag} OUTER BODY TEXT`),
        ]),
      sentBody: bigBody,
    },
  ];
  {
    const rows: Any[] = [];
    for (const shape of shapes) {
      const tag = `L9${shape.key}`;
      const { messageId, threadId, raw } = await insertMessage(`L9 ${shape.key}`, rfc822(`L9 ${shape.key}`, shape.root(tag)));
      const sent = { plain: shape.sentBody };
      const whole: Any = {};
      const get_message: Any = {};
      const get_thread: Any = {};
      for (const [side, server] of SIDES) {
        whole[side] = await server.call('get_message', { messageId, messageFormat: 'FULL_CONTENT' });
        get_message[side] = view(whole[side], sent);
        const thread: Any = await server.call('get_thread', { threadId, messageFormat: 'FULL_CONTENT' });
        const inThread = thread.messages?.find((item: Any) => item.id === messageId);
        get_thread[side] = inThread ? view(inThread, sent) : 'not found';
      }
      // Whatever the head still lists with an id and no filename: read it back.
      const readBack: Any[] = [];
      for (const entry of (whole['head'].attachments ?? []).filter((item: Any) => item.id && !item.filename)) {
        const download: Any = await HEAD.call('download_attachment', { messageId, attachmentId: entry.id });
        const bytes = Buffer.from(download.data ?? '', 'base64url');
        readBack.push({ partId: entry.partId, bytes: bytes.length, text: body(bytes.toString('utf8'), shape.sentBody) });
      }
      rows.push({
        case: shape.key,
        sent: shape.describes,
        messageId,
        'Gmail users.messages.get format=full, MIME parts': partTable(raw.payload),
        'get_message FULL_CONTENT': get_message,
        'get_message: base and head deep-equal (attachment ids masked)': masked(whole['base']) === masked(whole['head']),
        'get_thread FULL_CONTENT, this message': get_thread,
        'get_thread: base and head deep-equal': JSON.stringify(get_thread['base']) === JSON.stringify(get_thread['head']),
        'download_attachment (head) on each part get_message lists with an id and no filename': readBack.length ? readBack : 'none listed',
      });
    }
    record('L9 which part is the body: messages stored with insert_message, the same tools/call to each server', { rows });
  }

  // L10: the same shapes as drafts, one draft per server, stored with users.drafts.create from
  // the same RFC 822: get_draft in both views, get_message, then update_draft with only
  // `subject`, and the draft Gmail holds afterwards.
  {
    const out: Any = {};
    for (const key of ['i', 'p', 'q', 'r', 's', 't', 'u', 'v', 'd']) {
      const shape = shapes.find((entry) => entry.key === key) as Shape;
      const sent = { plain: shape.sentBody };
      out[key] = { sent: shape.describes };
      for (const [side, server] of SIDES) {
        const tag = `L10${key}${side}`;
        const { draftId, messageId, raw } = await createRawDraft(`L10 ${key} ${side}`, rfc822(`L10 ${key} ${side}`, shape.root(tag)));
        const full = await server.attempt('get_draft', { draftId, messageFormat: 'FULL_CONTENT' });
        const text = await server.attempt('get_draft', { draftId, messageFormat: 'PLAIN_TEXT' });
        const message = await server.attempt('get_message', { messageId, messageFormat: 'FULL_CONTENT' });
        const args = { draftId, subject: subject(`L10 ${key} ${side} renamed`) };
        const updated = await server.attempt('update_draft', args);
        const { data: after } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
        const messageIdAfter = await track(draftId);
        out[key][side] = {
          draftId,
          'Gmail users.drafts.get format=full as created, MIME parts': partTable(raw.message?.payload),
          'get_draft FULL_CONTENT': full.error ? { error: full.error } : view(full.ok, sent),
          'get_draft PLAIN_TEXT': text.error ? { error: text.error } : view(text.ok, sent),
          'get_message FULL_CONTENT': message.error ? { error: message.error } : view(message.ok, sent),
          'update_draft with only `subject`, result': updated.error ? { error: updated.error } : { subject: updated.ok.subject, ...view(updated.ok, sent) },
          'Gmail users.drafts.get format=full afterwards, MIME parts': partTable(after.message?.payload),
          'text parts Gmail holds afterwards': await textsHeld(messageIdAfter, after.message?.payload, sent),
        };
      }
    }
    record('L10 the same shapes as drafts: reads, then update_draft with only `subject`, one draft per server', out);
  }

  // L11: how many attachment reads the head's handlers make. The wire does not show requests,
  // so the head's handlers are imported from src/ and given a client that counts them.
  {
    const counted = gmailApi({ version: 'v1', auth });
    let reads = 0;
    const original = counted.users.messages.attachments.get.bind(counted.users.messages.attachments);
    counted.users.messages.attachments.get = ((...args: Any[]) => {
      reads++;
      return (original as Any)(...args);
    }) as Any;
    const load = async (name: string) => {
      const { handler } = await import(`${head}/src/gmail/tools/${name}/handler.ts`);
      const { schema } = await import(`${head}/src/gmail/tools/${name}/schema.ts`);
      return (args: Any) => handler(counted, schema.input.parse(args));
    };
    const getMessage = await load('get_message');
    const getDraft = await load('get_draft');
    const updateDraft = await load('update_draft');
    const count = async (run: () => Promise<Any>) => {
      reads = 0;
      await run();
      return reads;
    };
    const small = await createDraft('L11 small', { body: 'L11 small plain body' });
    const both = await createDraft('L11 both stored', { body: bigPlain('L11') });
    const rows: Any = {
      'L3 draft (a small plain body and a stored HTML body)': {
        'get_message FULL_CONTENT': await count(() => getMessage({ messageId: l3.messageId, messageFormat: 'FULL_CONTENT' })),
        'get_message PLAIN_TEXT': await count(() => getMessage({ messageId: l3.messageId, messageFormat: 'PLAIN_TEXT' })),
        'get_message MINIMAL': await count(() => getMessage({ messageId: l3.messageId, messageFormat: 'MINIMAL' })),
        'get_message METADATA_ONLY': await count(() => getMessage({ messageId: l3.messageId, messageFormat: 'METADATA_ONLY' })),
        'get_draft FULL_CONTENT': await count(() => getDraft({ draftId: l3.draftId, messageFormat: 'FULL_CONTENT' })),
        'get_draft MINIMAL': await count(() => getDraft({ draftId: l3.draftId, messageFormat: 'MINIMAL' })),
      },
      'a draft with one small body in place': {
        'get_message FULL_CONTENT': await count(() => getMessage({ messageId: small.messageId, messageFormat: 'FULL_CONTENT' })),
        'get_draft FULL_CONTENT': await count(() => getDraft({ draftId: small.draftId, messageFormat: 'FULL_CONTENT' })),
        'update_draft with only `subject`': await count(() => updateDraft({ draftId: small.draftId, subject: subject('L11 small renamed') })),
      },
      'a draft with a stored plain body and a stored HTML body': {
        'get_message FULL_CONTENT': await count(() => getMessage({ messageId: both.messageId, messageFormat: 'FULL_CONTENT' })),
        'get_draft FULL_CONTENT': await count(() => getDraft({ draftId: both.draftId, messageFormat: 'FULL_CONTENT' })),
        'update_draft with only `subject` (the read before the replacement, then the read-back of the new draft)': await count(() =>
          updateDraft({ draftId: both.draftId, subject: subject('L11 both renamed') }),
        ),
      },
    };
    await track(small.draftId);
    await track(both.draftId);
    record('L11 users.messages.attachments.get requests made by the head\'s handlers (imported from src/, counting client)', rows);
  }
} catch (error) {
  record('THE PASS STOPPED ON AN ERROR', { error: redact(String((error as Error).stack ?? error)) });
  process.exitCode = 1;
} finally {
  // Pairwise cleanup: permanently delete everything this pass created, and confirm it gone.
  const cleanup: Any[] = [];
  for (const draft of drafts) {
    await track(draft.draftId).catch(() => '');
    const deleted = await HEAD.attempt('delete_draft', { draftId: draft.draftId });
    const messagesGone: Any = {};
    for (const id of draft.messageIds) messagesGone[id] = await gone('messages', id);
    cleanup.push({
      created: draft.label,
      draftId: draft.draftId,
      delete_draft: deleted.error ?? 'ok',
      draft: await gone('drafts', draft.draftId),
      'every message id the draft had': messagesGone,
    });
  }
  for (const message of messages) {
    const deleted = await HEAD.attempt('delete_message', { messageId: message.messageId });
    cleanup.push({
      created: message.label,
      messageId: message.messageId,
      delete_message: deleted.error ?? 'ok',
      message: await gone('messages', message.messageId),
    });
  }
  const query = `subject:"issue-446-proof ${runId}"`;
  const { data: leftDrafts } = await gmail.users.drafts.list({ userId: 'me', q: query });
  const { data: leftMessages } = await gmail.users.messages.list({ userId: 'me', q: query, includeSpamTrash: true });
  record('cleanup: everything this pass created, deleted and confirmed gone', {
    created: { drafts: drafts.length, insertedMessages: messages.length },
    'anything STILL PRESENT': JSON.stringify(cleanup).includes('STILL PRESENT'),
    cleanup,
    [`drafts still matching ${query}`]: leftDrafts.drafts?.length ?? 0,
    [`messages still matching ${query} (spam and trash included)`]: leftMessages.messages?.length ?? 0,
  });
  await HEAD.close();
  await BASE.close();
  writeFileSync(
    outArg,
    `${redact(JSON.stringify({ issue: 446, runId, capturedAt: new Date().toISOString(), steps: log }, null, 2))}\n`,
  );
}
