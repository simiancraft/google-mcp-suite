// Live before/after pass for issue #446 (Gmail text bodies stored behind attachmentId).
//
// Usage: GOOGLE_MCP_ACCOUNT=<a test account> bun stored-bodies-live-c038276.ts <head checkout> <base checkout> <out.json> [<previous checkout>]
//
// All checkouts must be installed and built (`bun install --frozen-lockfile && bun run build`).
// The optional previous checkout is a third server, used in S8 and S9, where the body choice
// between a file part and a body part is compared across base, previous, and head. In S8 the
// staged get_message handler of each checkout is called as well, get_thread is called on each
// server, and every part the head lists with a download id and no filename is read back with
// download_attachment. S9 puts the S8 case i shape in a draft: the served and staged draft
// reads, list_drafts, and the staged update_draft of each checkout with only `subject`.
// S10 (added at c038276) asks Gmail for the shape the staged tools' wider file rule strips: a
// stored text body inside an unnamed multipart/mixed with Content-Disposition: attachment. Two
// variants, each as an inserted message and as one draft per checkout: the staged reads in both
// views, the staged update_draft with only `subject`, and the draft Gmail holds afterwards.
// Served operations are called over MCP stdio against `node <checkout>/dist/gmail/index.js`,
// one server per checkout, so the same tools/call request is answered by the base and by the
// head. The staged (unregistered) tool handlers cannot be reached on the wire, so they are
// imported from each checkout's src/ and called with one authorized client.
//
// Pairwise: every draft and message this pass reads or changes is one it created, and each is
// permanently deleted and confirmed gone (404) before the pass ends. The account's address is
// replaced with <account> in everything written, and its label is not written at all. Run this
// against a dedicated test account only.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [headArg, baseArg, outArg, prevArg] = process.argv.slice(2);
if (!headArg || !baseArg || !outArg) throw new Error('usage: live.ts <head> <base> <out.json>');
const head = resolve(headArg);
const base = resolve(baseArg);
const prev = prevArg ? resolve(prevArg) : undefined;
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

const gmail = gmailApi({ version: 'v1', auth: await authorizedClient(account) });
const { data: profile } = await gmail.users.getProfile({ userId: 'me' });
const address: string = profile.emailAddress ?? '';

const runId = Date.now().toString(36);
const log: Any[] = [];
const record = (step: string, detail: Any) => {
  log.push({ step, ...detail });
  console.log(`\n## ${step}\n${redact(JSON.stringify(detail, null, 2))}`);
};
function redact(text: string): string {
  return address ? text.split(address).join('<account>') : text;
}

// ---------------------------------------------------------------- bodies

function lines(tag: string, bytes: number, wrap: (line: string) => string): string {
  const out: string[] = [];
  let size = 0;
  for (let i = 1; size < bytes; i++) {
    const line = wrap(
      `${tag} line ${String(i).padStart(6, '0')}: naïve café, 日本語, ✓ stored-body proof`,
    );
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

const body = (text: string | undefined, sent?: string) =>
  text === undefined
    ? 'absent'
    : {
        characters: text.length,
        sha256: sha(text),
        ...(sent === undefined ? {} : { comparedToSent: relation(text, sent) }),
      };

/** The parts of an operation result that this issue is about. */
function projection(result: Any, sent: { plain?: string; html?: string } = {}) {
  return {
    subject: result.subject,
    plaintextBody: body(result.plaintextBody, sent.plain),
    htmlBody: body(result.htmlBody, sent.html),
    attachments:
      result.attachments?.map((entry: Any) => ({
        filename: entry.filename,
        mimeType: entry.mimeType,
        partId: entry.partId,
        idCharacters: entry.id?.length,
      })) ?? 'absent',
    attachmentIds: result.attachmentIds ? `${result.attachmentIds.length} id(s)` : 'absent',
  };
}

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
    attachmentId: part.body?.attachmentId
      ? `${part.body.attachmentId.length} characters`
      : 'none',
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
    const result = await client.callTool({ name, arguments: args }, undefined, {
      timeout: 300_000,
    });
    if (result.isError) throw new Error(`${name}: ${result.content?.[0]?.text}`);
    return result.structuredContent;
  };
  /** A call that is allowed to fail; the failure text is the result. */
  const attempt = async (name: string, args: Any) => {
    try {
      return { ok: await call(name, args) };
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
      servesTheseOperations: ['get_message', 'get_draft', 'update_draft'].every((name) =>
        tools.some((tool: Any) => tool.name === name),
      ),
      'sha256(dist/gmail/lib/message.js)': sha(readFileSync(`${root}/dist/gmail/lib/message.js`)),
    },
  };
}

const HEAD = await connect(head);
const BASE = await connect(base);
const PREV = prev ? await connect(prev) : undefined;
record('servers under test (MCP stdio, node dist/gmail/index.js)', {
  account: 'a dedicated test account',
  base: BASE.about,
  ...(PREV ? { previous: PREV.about } : {}),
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

async function createDraft(label: string, args: Any) {
  const created: Any = await HEAD.call('create_draft', {
    to: TO,
    subject: subject(label),
    ...args,
  });
  drafts.push({ draftId: created.id, messageIds: [], label });
  await track(created.id);
  const { data } = await gmail.users.drafts.get({ userId: 'me', id: created.id, format: 'full' });
  return { draftId: created.id as string, messageId: data.message?.id as string, raw: data };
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

function findPart(part: Any, mimeType: string): Any {
  if (!part) return undefined;
  if (part.mimeType === mimeType && !part.filename) return part;
  for (const child of part.parts ?? []) {
    const hit = findPart(child, mimeType);
    if (hit) return hit;
  }
  return undefined;
}

const stagedFrom = async (root: string, tool: string) =>
  (await import(`${root}/src/gmail/tools/${tool}/handler.ts`)).handler;

// ---------------------------------------------------------------- the pass

try {
  // S0: control. A body Gmail keeps in place reads the same before and after.
  {
    const html = bigHtml('S0', 200_000);
    const { draftId, messageId, raw } = await createDraft('S0 control', {
      body: 'S0 small plain body',
      htmlBody: html,
    });
    const before: Any = await BASE.call('get_draft', { draftId });
    const after: Any = await HEAD.call('get_draft', { draftId });
    const beforeMessage: Any = await BASE.call('get_message', { messageId });
    const afterMessage: Any = await HEAD.call('get_message', { messageId });
    record('S0 control: a 0.2 MB HTML body, which Gmail keeps in place', {
      draftId,
      messageId,
      'Gmail users.drafts.get format=full, MIME parts': partTable(raw.message?.payload),
      'get_draft (head)': projection(after, { html }),
      'get_draft result is deep-equal between base and head':
        JSON.stringify(before) === JSON.stringify(after),
      'get_message result is deep-equal between base and head':
        JSON.stringify(beforeMessage) === JSON.stringify(afterMessage),
    });
  }

  // S0b: where Gmail starts storing a body apart (the docs say "about 1 MB").
  {
    const rows: Any[] = [];
    for (const bytes of [500_000, 1_000_000]) {
      const { raw } = await createDraft(`S0b threshold ${bytes}`, {
        body: 'S0b small plain body',
        htmlBody: bigHtml('S0b', bytes),
      });
      const part = partTable(raw.message?.payload).find((row) => row.mimeType === 'text/html');
      rows.push({ htmlBytesBeforeCrlf: bytes, 'text/html part': part });
    }
    record('S0b threshold: 0.5 MB and 1.0 MB HTML bodies, Gmail users.drafts.get format=full', {
      rows,
    });
  }

  // S1: the probe (acceptance 1) and the served reads (acceptance 2 and 4).
  let s1: { draftId: string; messageId: string };
  {
    const html = bigHtml('S1');
    const plain = 'S1 small plain body';
    const { draftId, messageId, raw } = await createDraft('S1 stored html', {
      body: plain,
      htmlBody: html,
    });
    s1 = { draftId, messageId };
    const { data: rawMessage } = await gmail.users.messages.get({
      userId: 'me',
      id: messageId,
      format: 'full',
    });
    const htmlPart = findPart(raw.message?.payload, 'text/html');
    const stored = htmlPart?.body?.attachmentId ? await storedBytes(messageId, htmlPart) : undefined;
    record('S1 probe: a 1.25 MB HTML body, read from Gmail directly', {
      draftId,
      messageId,
      sent: { htmlBody: body(html), body: body(plain) },
      'Gmail users.drafts.get format=full, MIME parts': partTable(raw.message?.payload),
      'Gmail users.messages.get format=full, MIME parts': partTable(rawMessage.payload),
      'Gmail users.messages.attachments.get on the text/html part': body(stored, html),
    });
    record('S1 served get_draft and get_message, same tools/call to each server', {
      request: {
        get_draft: { draftId },
        get_message: { messageId },
      },
      base: {
        get_draft: projection(await BASE.call('get_draft', { draftId }), { plain, html }),
        get_message: projection(await BASE.call('get_message', { messageId }), { plain, html }),
      },
      head: {
        get_draft: projection(await HEAD.call('get_draft', { draftId }), { plain, html }),
        get_message: projection(await HEAD.call('get_message', { messageId }), { plain, html }),
        'get_message MINIMAL (no body is read)': projection(
          await HEAD.call('get_message', { messageId, messageFormat: 'MINIMAL' }),
        ),
      },
    });
  }

  // S1b: operations the change leaves alone (documented in COVERAGE.md), at the head.
  {
    const { data } = await gmail.users.drafts.get({ userId: 'me', id: s1.draftId, format: 'minimal' });
    const threadId = data.message?.threadId ?? '';
    const thread: Any = await HEAD.call('get_thread', { threadId, messageFormat: 'FULL_CONTENT' });
    const listed: Any = await HEAD.call('list_drafts', {
      query: `subject:"issue-446-proof ${runId} S1"`,
      view: 'DRAFT_VIEW_FULL',
    });
    const message = thread.messages?.find((entry: Any) => entry.id === s1.messageId);
    const attachmentId = message?.attachments?.[0]?.id;
    const download: Any = attachmentId
      ? await HEAD.call('download_attachment', { messageId: s1.messageId, attachmentId })
      : undefined;
    const sentHtml = bigHtml('S1');
    record('S1b unchanged at head: get_thread and list_drafts do not read the stored body', {
      'get_thread FULL_CONTENT, the S1 message': message ? projection(message, { html: sentHtml }) : 'not found',
      'list_drafts DRAFT_VIEW_FULL, the S1 draft': listed.drafts
        ?.filter((entry: Any) => entry.id === s1.draftId)
        .map((entry: Any) => projection(entry, { html: sentHtml })),
      'download_attachment with the id get_thread lists': download
        ? {
            size: download.size,
            decoded: body(Buffer.from(download.data ?? '', 'base64url').toString('utf8'), sentHtml),
          }
        : 'no attachment id listed',
    });
  }

  // S2: served update_draft returns the body it just wrote, when Gmail stores it.
  {
    const plain = bigPlain('S2');
    const args = { draftId: s1.draftId, to: TO, subject: subject('S2 updated'), body: plain };
    const before = projection(await BASE.call('update_draft', args), { plain });
    await track(s1.draftId);
    const after = projection(await HEAD.call('update_draft', args), { plain });
    await track(s1.draftId);
    const { data } = await gmail.users.drafts.get({
      userId: 'me',
      id: s1.draftId,
      format: 'full',
    });
    record('S2 served update_draft with a 1.25 MB plain body (HTML alternative derived)', {
      request: { ...args, body: body(plain) },
      base: { update_draft: before },
      head: { update_draft: after },
      'Gmail users.drafts.get format=full after the head call, MIME parts': partTable(
        data.message?.payload,
      ),
    });
  }

  // S3: a stored body beside real files, two of them text files.
  {
    const html = bigHtml('S3');
    const plain = 'S3 small plain body';
    const notes = bigPlain('S3 notes.txt file', 1_100_000);
    const { draftId, messageId, raw } = await createDraft('S3 stored html beside files', {
      body: plain,
      htmlBody: html,
      attachments: [
        {
          filename: 'notes.txt',
          mimeType: 'text/plain',
          content: Buffer.from(notes).toString('base64'),
        },
        {
          filename: 'page.html',
          mimeType: 'text/html',
          content: Buffer.from('<p>S3 a small attached HTML file</p>').toString('base64'),
        },
      ],
    });
    record('S3 a stored HTML body beside a 1.1 MB text/plain file and a text/html file', {
      draftId,
      messageId,
      'Gmail users.drafts.get format=full, MIME parts': partTable(raw.message?.payload),
      base: {
        get_draft: projection(await BASE.call('get_draft', { draftId }), { plain, html }),
        get_message: projection(await BASE.call('get_message', { messageId }), { plain, html }),
      },
      head: {
        get_draft: projection(await HEAD.call('get_draft', { draftId }), { plain, html }),
        get_message: projection(await HEAD.call('get_message', { messageId }), { plain, html }),
      },
    });
  }

  // S4: a message that is not a draft (stored with insert_message, never sent).
  {
    const html = bigHtml('S4').replace(/\n/g, '\r\n');
    const rfc822 = [
      'From: Proof Sender <sender-446@example.com>',
      'To: Proof Recipient <recipient-446@example.com>',
      `Subject: ${subject('S4 inserted message')}`,
      `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
      `Message-ID: <issue-446-proof-${runId}@example.com>`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from(html)
        .toString('base64')
        .replace(/.{76}/g, '$&\r\n'),
      '',
    ].join('\r\n');
    const inserted: Any = await HEAD.call('insert_message', {
      raw: Buffer.from(rfc822).toString('base64url'),
    });
    const messageId: string = inserted.id;
    messages.push({ messageId, label: 'S4 inserted message' });
    const { data } = await gmail.users.messages.get({ userId: 'me', id: messageId, format: 'full' });
    record('S4 a non-draft message: single-part 1.25 MB text/html stored with insert_message', {
      messageId,
      labelIds: data.labelIds ?? [],
      'Gmail users.messages.get format=full, MIME parts': partTable(data.payload),
      base: { get_message: projection(await BASE.call('get_message', { messageId }), { html }) },
      head: { get_message: projection(await HEAD.call('get_message', { messageId }), { html }) },
    });
  }

  // S5: staged update_draft with neither body nor htmlBody (acceptance 3). Not served, so the
  // handlers are imported from each checkout and called directly.
  {
    const html = bigHtml('S5');
    const plain = 'S5 small plain body';
    const stagedUpdate = { base: await stagedFrom(base, 'update_draft'), head: await stagedFrom(head, 'update_draft') };
    const outcome: Any = {};
    for (const side of ['base', 'head'] as const) {
      const { draftId, messageId: before } = await createDraft(`S5 ${side} keep`, {
        body: plain,
        htmlBody: html,
      });
      const args = { draftId, subject: subject(`S5 ${side} renamed`) };
      let result: Any;
      try {
        result = projection(await stagedUpdate[side](gmail, args), { plain, html });
      } catch (error) {
        result = { error: redact(String((error as Error).message)) };
      }
      const { data } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
      await track(draftId);
      const htmlPart = findPart(data.message?.payload, 'text/html');
      outcome[side] = {
        request: args,
        draftId,
        messageIdBefore: before,
        messageIdAfter: data.message?.id,
        'staged update_draft result': result,
        'Gmail users.drafts.get format=full afterwards, MIME parts': partTable(
          data.message?.payload,
        ),
        'text/html in the draft afterwards': htmlPart?.body?.attachmentId
          ? body(await storedBytes(data.message?.id ?? '', htmlPart), html)
          : htmlPart?.body?.data
            ? body(Buffer.from(htmlPart.body.data, 'base64url').toString('utf8'), html)
            : 'no text/html part',
      };
    }
    record('S5 staged update_draft with only `subject`: draft has a stored 1.25 MB HTML body', outcome);
  }

  // S6: both bodies stored; staged reads, then the staged keep path with two stored reads.
  {
    const html = bigHtml('S6');
    const plain = bigPlain('S6');
    const { draftId, messageId, raw } = await createDraft('S6 both stored', {
      body: plain,
      htmlBody: html,
    });
    const getDraft = await stagedFrom(head, 'get_draft');
    const getMessage = await stagedFrom(head, 'get_message');
    const update = await stagedFrom(head, 'update_draft');
    const failure = async (run: () => Promise<Any>) => {
      try {
        await run();
        return 'returned without error';
      } catch (error) {
        return redact(String((error as Error).message));
      }
    };
    const reads = {
      'get_draft FULL_CONTENT': projection(
        await getDraft(gmail, { draftId, messageFormat: 'FULL_CONTENT' }),
        { plain, html },
      ),
      'get_draft PLAIN_TEXT': projection(
        await getDraft(gmail, { draftId, messageFormat: 'PLAIN_TEXT' }),
        { plain },
      ),
      'get_message FULL_CONTENT': projection(
        await getMessage(gmail, { messageId, messageFormat: 'FULL_CONTENT' }),
        { plain, html },
      ),
      'get_message PLAIN_TEXT': projection(
        await getMessage(gmail, { messageId, messageFormat: 'PLAIN_TEXT' }),
        { plain },
      ),
      'get_draft RAW (unchanged: refused)': await failure(() =>
        getDraft(gmail, { draftId, messageFormat: 'RAW' }),
      ),
      'get_message RAW (unchanged: refused)': await failure(() =>
        getMessage(gmail, { messageId, messageFormat: 'RAW' }),
      ),
    };
    const args = { draftId, subject: subject('S6 renamed') };
    const kept = projection(await update(gmail, args), { plain, html });
    const { data } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
    await track(draftId);
    record('S6 staged tools at head: both bodies stored (1.25 MB plain and 1.25 MB HTML)', {
      draftId,
      messageId,
      'Gmail users.drafts.get format=full, MIME parts': partTable(raw.message?.payload),
      'staged reads (head)': reads,
      'staged update_draft with only `subject` (head)': { request: args, result: kept },
      'Gmail users.drafts.get format=full afterwards, MIME parts': partTable(
        data.message?.payload,
      ),
      'served get_draft (head) afterwards': projection(await HEAD.call('get_draft', { draftId }), {
        plain,
        html,
      }),
    });
  }

  // S7: the staged keep path on small bodies that Gmail keeps in place, base and head. Shows
  // whether the trailing CRLF added per pass in S5 and S6 comes from this change.
  {
    const html = '<p>S7 small html body</p>';
    const plain = 'S7 small plain body';
    const outcome: Any = {};
    for (const side of ['base', 'head'] as const) {
      const update = await stagedFrom(side === 'base' ? base : head, 'update_draft');
      const { draftId, raw } = await createDraft(`S7 ${side} small`, { body: plain, htmlBody: html });
      const created = projection(await HEAD.call('get_draft', { draftId }), { plain, html });
      const passes: Any[] = [];
      for (const pass of [1, 2]) {
        const result = await update(gmail, { draftId, subject: subject(`S7 ${side} pass ${pass}`) });
        await track(draftId);
        passes.push(projection(result, { plain, html }));
      }
      outcome[side] = {
        draftId,
        'Gmail users.drafts.get format=full, MIME parts': partTable(raw.message?.payload),
        'as created': created,
        'after staged update_draft with only `subject`, pass 1': passes[0],
        'after staged update_draft with only `subject`, pass 2': passes[1],
      };
    }
    record('S7 staged update_draft keep path on small in-place bodies (no stored body involved)', outcome);
  }

  // S8: file parts ahead of the body. Each message is whole RFC 822 stored with insert_message
  // (never sent), so the part order and headers are exactly the ones written here. Shows what
  // Gmail returns for each kind of file part (inline data or an attachmentId) and which part
  // each checkout projects as the body.
  {
    const small = (value: Any) =>
      value === undefined ? 'absent' : value.length <= 200 ? value : body(value);
    const view = (result: Any, sentBody?: string) => ({
      plaintextBody:
        sentBody !== undefined && result.plaintextBody?.length > 200
          ? body(result.plaintextBody, sentBody)
          : small(result.plaintextBody),
      htmlBody: small(result.htmlBody),
      attachments:
        result.attachments?.map((entry: Any) => ({
          filename: entry.filename,
          mimeType: entry.mimeType,
          partId: entry.partId,
          id: entry.id ? `${entry.id.length} characters` : 'none',
        })) ?? 'absent',
      attachmentIds: result.attachmentIds ? `${result.attachmentIds.length} id(s)` : 'absent',
    });
    const b64 = (value: string) => Buffer.from(value).toString('base64').replace(/.{76}/g, '$&\r\n');
    const part = (headers: string[], content: string) =>
      [...headers, 'Content-Transfer-Encoding: base64', '', b64(content)].join('\r\n');
    const mixed = (label: string, parts: string[]) => {
      const boundary = `issue446${runId}${label.replace(/\W/g, '')}`;
      return [
        'From: Proof Sender <sender-446@example.com>',
        'To: Proof Recipient <recipient-446@example.com>',
        `Subject: ${subject(`S8 ${label}`)}`,
        `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
        `Message-ID: <issue-446-proof-${runId}-${label.replace(/\W/g, '')}@example.com>`,
        'MIME-Version: 1.0',
        `Content-Type: multipart/mixed; boundary="${boundary}"`,
        '',
        ...parts.flatMap((entry) => [`--${boundary}`, entry]),
        `--${boundary}--`,
        '',
      ].join('\r\n');
    };
    const TEXT = 'Content-Type: text/plain; charset=UTF-8';
    const bigBody = bigPlain('S8 body').replace(/\n/g, '\r\n');
    const bigDisposed = bigPlain('S8 disposed').replace(/\n/g, '\r\n');
    const nested = [
      'From: Inner Sender <inner-446@example.com>',
      'To: Inner Recipient <inner-recipient-446@example.com>',
      'Subject: S8 inner message',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      'S8 INNER MESSAGE TEXT',
      '',
    ].join('\r\n');
    const cases: { label: string; describes: string; parts: string[]; sentBody?: string }[] = [
      {
        label: 'a named file then stored body',
        describes:
          'text/plain notes.txt (Content-Disposition: attachment; filename) ahead of a 1.25 MB text/plain body',
        parts: [
          part(
            [`${TEXT}; name="notes.txt"`, 'Content-Disposition: attachment; filename="notes.txt"'],
            'S8a NOTES FILE TEXT',
          ),
          part([TEXT], bigBody),
        ],
        sentBody: bigBody,
      },
      {
        label: 'b named file then small body',
        describes:
          'text/plain notes.txt (Content-Disposition: attachment; filename) ahead of a small text/plain body',
        parts: [
          part(
            [`${TEXT}; name="notes.txt"`, 'Content-Disposition: attachment; filename="notes.txt"'],
            'S8b NOTES FILE TEXT',
          ),
          part([TEXT], 'S8b BODY TEXT'),
        ],
      },
      {
        label: 'c disposition only then small body',
        describes:
          'text/plain with Content-Disposition: attachment and no filename anywhere, ahead of a small text/plain body',
        parts: [
          part([TEXT, 'Content-Disposition: attachment'], 'S8c DISPOSED TEXT'),
          part([TEXT], 'S8c BODY TEXT'),
        ],
      },
      {
        label: 'd disposition only alone',
        describes:
          'text/plain with Content-Disposition: attachment and no filename, the only text in the message',
        parts: [part([TEXT, 'Content-Disposition: attachment'], 'S8d DISPOSED TEXT')],
      },
      {
        label: 'e inline named file then small body',
        describes:
          'text/plain inline.txt (Content-Disposition: inline; filename) ahead of a small text/plain body',
        parts: [
          part(
            [`${TEXT}; name="inline.txt"`, 'Content-Disposition: inline; filename="inline.txt"'],
            'S8e INLINE FILE TEXT',
          ),
          part([TEXT], 'S8e BODY TEXT'),
        ],
      },
      {
        label: 'f name parameter only then small body',
        describes:
          'text/plain with a Content-Type name parameter and no Content-Disposition, ahead of a small text/plain body',
        parts: [
          part([`${TEXT}; name="named.txt"`], 'S8f NAMED PART TEXT'),
          part([TEXT], 'S8f BODY TEXT'),
        ],
      },
      {
        label: 'g rfc822 then small body',
        describes:
          'message/rfc822 with no filename (a forwarded message) ahead of a small text/plain body',
        parts: [
          ['Content-Type: message/rfc822', '', nested].join('\r\n'),
          part([TEXT], 'S8g OUTER BODY TEXT'),
        ],
      },
      {
        label: 'h rfc822 attachment then small body',
        describes:
          'message/rfc822 forwarded.eml (Content-Disposition: attachment; filename) ahead of a small text/plain body',
        parts: [
          [
            'Content-Type: message/rfc822; name="forwarded.eml"',
            'Content-Disposition: attachment; filename="forwarded.eml"',
            '',
            nested,
          ].join('\r\n'),
          part([TEXT], 'S8h OUTER BODY TEXT'),
        ],
      },
      {
        label: 'i disposition only then stored body',
        describes:
          'text/plain with Content-Disposition: attachment and no filename (small), ahead of a 1.25 MB text/plain body',
        parts: [
          part([TEXT, 'Content-Disposition: attachment'], 'S8i DISPOSED TEXT'),
          part([TEXT], bigBody),
        ],
        sentBody: bigBody,
      },
      {
        label: 'j large disposition only alone',
        describes:
          'a 1.25 MB text/plain with Content-Disposition: attachment and no filename, the only text in the message',
        parts: [part([TEXT, 'Content-Disposition: attachment'], bigDisposed)],
        sentBody: bigDisposed,
      },
      {
        label: 'k large disposition only then small body',
        describes:
          'a 1.25 MB text/plain with Content-Disposition: attachment and no filename, ahead of a small text/plain body',
        parts: [
          part([TEXT, 'Content-Disposition: attachment'], bigDisposed),
          part([TEXT], 'S8k BODY TEXT'),
        ],
        sentBody: bigDisposed,
      },
      {
        label: 'l rfc822 disposition only then small body',
        describes:
          'message/rfc822 with Content-Disposition: attachment and no filename ahead of a small text/plain body',
        parts: [
          ['Content-Type: message/rfc822', 'Content-Disposition: attachment', '', nested].join(
            '\r\n',
          ),
          part([TEXT], 'S8l OUTER BODY TEXT'),
        ],
      },
      {
        label: 'm html disposition only then small plain body',
        describes:
          'text/html with Content-Disposition: attachment and no filename, ahead of a small text/plain body',
        parts: [
          part(
            ['Content-Type: text/html; charset=UTF-8', 'Content-Disposition: attachment'],
            '<p>S8m DISPOSED HTML</p>',
          ),
          part([TEXT], 'S8m BODY TEXT'),
        ],
      },
      {
        label: 'n multipart disposition only then small body',
        describes:
          'a nested multipart/mixed with Content-Disposition: attachment and no filename, holding one text/plain part, ahead of a small text/plain body',
        parts: [
          [
            `Content-Type: multipart/mixed; boundary="inner446${runId}"`,
            'Content-Disposition: attachment',
            '',
            `--inner446${runId}`,
            part([TEXT], 'S8n INNER PART TEXT'),
            `--inner446${runId}--`,
            '',
          ].join('\r\n'),
          part([TEXT], 'S8n OUTER BODY TEXT'),
        ],
      },
    ];
    // Gmail issues a different attachment id on each read, so results are compared with each
    // id replaced by its length.
    const masked = (result: Any) =>
      JSON.stringify({
        ...result,
        attachments: result.attachments?.map((item: Any) => ({
          ...item,
          id: item.id ? `${item.id.length} characters` : undefined,
        })),
        attachmentIds: result.attachmentIds?.map((id: string) => `${id.length} characters`),
      });
    const rows: Any[] = [];
    for (const entry of cases) {
      const inserted: Any = await HEAD.call('insert_message', {
        raw: Buffer.from(mixed(entry.label, entry.parts)).toString('base64url'),
      });
      const messageId: string = inserted.id;
      messages.push({ messageId, label: `S8 ${entry.label}` });
      const { data } = await gmail.users.messages.get({
        userId: 'me',
        id: messageId,
        format: 'full',
      });
      const servers: [string, Any][] = [
        ['base', BASE],
        ...(PREV ? ([['previous', PREV]] as [string, Any][]) : []),
        ['head', HEAD],
      ];
      const get_message: Any = {};
      const whole: Any = {};
      for (const [side, server] of servers) {
        whole[side] = await server.call('get_message', { messageId });
        get_message[side] = view(whole[side], entry.sentBody);
      }
      // get_thread does not read stored bodies; the same message through each server.
      const get_thread: Any = {};
      for (const [side, server] of servers) {
        const thread: Any = await server.call('get_thread', {
          threadId: data.threadId,
          messageFormat: 'FULL_CONTENT',
        });
        const entryInThread = thread.messages?.find((item: Any) => item.id === messageId);
        get_thread[side] = entryInThread ? view(entryInThread, entry.sentBody) : 'not found';
      }
      // The staged (unregistered) get_message of each checkout, called directly.
      const staged: Any = {};
      const roots: [string, string][] = [
        ['base', base],
        ...(prev ? ([['previous', prev]] as [string, string][]) : []),
        ['head', head],
      ];
      for (const [side, root] of roots) {
        try {
          const handler = await stagedFrom(root, 'get_message');
          staged[side] = view(
            await handler(gmail, { messageId, messageFormat: 'FULL_CONTENT' }),
            entry.sentBody,
          );
        } catch (error) {
          staged[side] = { error: redact(String((error as Error).message)) };
        }
      }
      // Every part the head lists with a download id and no filename, read back.
      const readBack: Any[] = [];
      for (const listed of whole.head.attachments ?? []) {
        if (!listed.id || listed.filename) continue;
        const download: Any = await HEAD.call('download_attachment', {
          messageId,
          attachmentId: listed.id,
        });
        const decoded = Buffer.from(download.data ?? '', 'base64url').toString('utf8');
        readBack.push({
          partId: listed.partId,
          mimeType: listed.mimeType,
          size: download.size,
          decoded: decoded.length <= 200 ? decoded : body(decoded, entry.sentBody),
        });
      }
      rows.push({
        case: entry.label,
        sent: entry.describes,
        messageId,
        'Gmail users.messages.get format=full, MIME parts': partTable(data.payload),
        get_message,
        'get_message result is deep-equal between base and head, attachment ids masked':
          masked(whole.base) === masked(whole.head),
        'get_message result is deep-equal between previous and head, attachment ids masked': PREV
          ? masked(whole.previous) === masked(whole.head)
          : 'no previous checkout given',
        'attachment ids are the same strings in the base read and the head read': whole.head
          .attachmentIds
          ? JSON.stringify(whole.base.attachmentIds) === JSON.stringify(whole.head.attachmentIds)
          : 'no ids listed',
        'get_thread FULL_CONTENT, this message (stored bodies are not read)': get_thread,
        'staged get_message FULL_CONTENT (not served), called directly': staged,
        'download_attachment (head) on each part listed with an id and no filename': readBack.length
          ? readBack
          : 'none listed',
      });
    }
    record('S8 file parts ahead of the body: what Gmail returns, and which part each checkout calls the body', {
      rows,
    });

    // S9: the S8 case i shape in a draft (stored with users.drafts.create, raw RFC 822): an
    // unnamed text/plain with Content-Disposition: attachment, then a 1.25 MB text/plain body.
    // One draft per checkout, because the staged update_draft replaces the draft it is given.
    const sides: [string, string, Any][] = [
      ['base', base, BASE],
      ...(prev && PREV ? ([['previous', prev, PREV]] as [string, string, Any][]) : []),
      ['head', head, HEAD],
    ];
    const plainOf = async (messageId: string, payload: Any) => {
      const found: Any[] = [];
      const walk = (node: Any) => {
        if (!node) return;
        if (node.mimeType === 'text/plain') found.push(node);
        for (const child of node.parts ?? []) walk(child);
      };
      walk(payload);
      const texts: Any[] = [];
      for (const node of found) {
        const textOf = node.body?.attachmentId
          ? await storedBytes(messageId, node)
          : Buffer.from(node.body?.data ?? '', 'base64url').toString('utf8');
        texts.push({
          partId: node.partId ?? '',
          held: node.body?.attachmentId ? 'behind an attachmentId' : 'in place',
          text: textOf.length <= 200 ? textOf : body(textOf, bigBody),
        });
      }
      return texts.length ? texts : 'no text/plain part';
    };
    const outcome: Any = {};
    for (const [side, root, server] of sides) {
      const label = `S9 ${side} disposition only then stored body`;
      const raw = mixed(label, [
        part([TEXT, 'Content-Disposition: attachment'], 'S9 DISPOSED TEXT'),
        part([TEXT], bigBody),
      ]);
      const { data: created } = await gmail.users.drafts.create({
        userId: 'me',
        requestBody: { message: { raw: Buffer.from(raw).toString('base64url') } },
      });
      const draftId = created.id ?? '';
      drafts.push({ draftId, messageIds: [], label });
      const messageId = await track(draftId);
      const { data: before } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
      const servedDraft: Any = await server.call('get_draft', { draftId });
      const servedMessage: Any = await server.call('get_message', { messageId });
      const listed: Any = await server.call('list_drafts', {
        query: `subject:"issue-446-proof ${runId} S9 ${side}"`,
        view: 'DRAFT_VIEW_FULL',
      });
      let stagedDraft: Any;
      try {
        stagedDraft = view(
          await (await stagedFrom(root, 'get_draft'))(gmail, { draftId, messageFormat: 'FULL_CONTENT' }),
          bigBody,
        );
      } catch (error) {
        stagedDraft = { error: redact(String((error as Error).message)) };
      }
      const args = { draftId, subject: subject(`S9 ${side} renamed`) };
      let updated: Any;
      try {
        updated = view(await (await stagedFrom(root, 'update_draft'))(gmail, args), bigBody);
      } catch (error) {
        updated = { error: redact(String((error as Error).message)) };
      }
      const { data: after } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
      await track(draftId);
      outcome[side] = {
        draftId,
        messageIdBefore: messageId,
        'Gmail users.drafts.get format=full as created, MIME parts': partTable(before.message?.payload),
        'served get_draft': view(servedDraft, bigBody),
        'served get_message': view(servedMessage, bigBody),
        'served list_drafts DRAFT_VIEW_FULL, this draft': listed.drafts
          ?.filter((item: Any) => item.id === draftId)
          .map((item: Any) => view(item, bigBody)),
        'staged get_draft FULL_CONTENT (not served), called directly': stagedDraft,
        'staged update_draft with only `subject` (not served), called directly': {
          request: args,
          result: updated,
        },
        messageIdAfter: after.message?.id,
        'Gmail users.drafts.get format=full afterwards, MIME parts': partTable(after.message?.payload),
        'text/plain in the draft afterwards': await plainOf(after.message?.id ?? '', after.message?.payload),
      };
    }
    record('S9 the S8 case i shape in a draft: served reads, list_drafts, and the staged update_draft with only `subject`', outcome);

    // S10: a stored body inside a part that is a file only by its disposition. The container
    // is an unnamed multipart/mixed with Content-Disposition: attachment. Variant p holds the
    // 1.25 MB text/plain alone; variant q holds a small text/html in place ahead of it, and a
    // named text file sits beside the container. What Gmail makes of each is recorded first;
    // the claims rest on the part table, not on what was written.
    const HTML = 'Content-Type: text/html; charset=UTF-8';
    const container = (label: string, inner: string[]) => {
      const boundary = `inner446${runId}${label.replace(/\W/g, '')}`;
      return [
        `Content-Type: multipart/mixed; boundary="${boundary}"`,
        'Content-Disposition: attachment',
        '',
        ...inner.flatMap((entry) => [`--${boundary}`, entry]),
        `--${boundary}--`,
        '',
      ].join('\r\n');
    };
    const variants: { key: string; describes: string; parts: (label: string) => string[] }[] = [
      {
        key: 'p',
        describes:
          'an unnamed multipart/mixed with Content-Disposition: attachment holding one 1.25 MB text/plain part; no other text',
        parts: (label) => [container(label, [part([TEXT], bigBody)])],
      },
      {
        key: 'q',
        describes:
          'the same container holding a small text/html part and then the 1.25 MB text/plain part; beside it text/plain notes.txt (Content-Disposition: attachment; filename)',
        parts: (label) => [
          container(label, [part([HTML], '<p>S10q INNER HTML</p>'), part([TEXT], bigBody)]),
          part(
            [`${TEXT}; name="notes.txt"`, 'Content-Disposition: attachment; filename="notes.txt"'],
            'S10q NOTES FILE TEXT',
          ),
        ],
      },
    ];
    const stagedCall = async (root: string, tool: string, args: Any) => {
      try {
        return view(await (await stagedFrom(root, tool))(gmail, args), bigBody);
      } catch (error) {
        return { error: redact(String((error as Error).message)) };
      }
    };
    const s10: Any = {};
    for (const variant of variants) {
      // As a message that is not a draft.
      const messageLabel = `S10${variant.key} message`;
      const inserted: Any = await HEAD.call('insert_message', {
        raw: Buffer.from(mixed(messageLabel, variant.parts(messageLabel))).toString('base64url'),
      });
      const insertedId: string = inserted.id;
      messages.push({ messageId: insertedId, label: messageLabel });
      const { data: insertedFull } = await gmail.users.messages.get({
        userId: 'me',
        id: insertedId,
        format: 'full',
      });
      const asMessage: Any = {
        messageId: insertedId,
        'Gmail users.messages.get format=full, MIME parts': partTable(insertedFull.payload),
      };
      for (const [side, root, server] of sides) {
        asMessage[side] = {
          'served get_message': view(await server.call('get_message', { messageId: insertedId }), bigBody),
          'staged get_message FULL_CONTENT (not served), called directly': await stagedCall(root, 'get_message', {
            messageId: insertedId,
            messageFormat: 'FULL_CONTENT',
          }),
          'staged get_message PLAIN_TEXT (not served), called directly': await stagedCall(root, 'get_message', {
            messageId: insertedId,
            messageFormat: 'PLAIN_TEXT',
          }),
        };
      }
      // As a draft, one per checkout, because the staged update_draft replaces the draft.
      const asDraft: Any = {};
      for (const [side, root, server] of sides) {
        const label = `S10${variant.key} ${side} draft`;
        const { data: created } = await gmail.users.drafts.create({
          userId: 'me',
          requestBody: {
            message: { raw: Buffer.from(mixed(label, variant.parts(label))).toString('base64url') },
          },
        });
        const draftId = created.id ?? '';
        drafts.push({ draftId, messageIds: [], label });
        const messageId = await track(draftId);
        const { data: before } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
        const servedDraft = view(await server.call('get_draft', { draftId }), bigBody);
        const servedMessage = view(await server.call('get_message', { messageId }), bigBody);
        const stagedReads = {
          'staged get_draft FULL_CONTENT': await stagedCall(root, 'get_draft', { draftId, messageFormat: 'FULL_CONTENT' }),
          'staged get_draft PLAIN_TEXT': await stagedCall(root, 'get_draft', { draftId, messageFormat: 'PLAIN_TEXT' }),
          'staged get_message FULL_CONTENT': await stagedCall(root, 'get_message', { messageId, messageFormat: 'FULL_CONTENT' }),
        };
        const args = { draftId, subject: subject(`S10${variant.key} ${side} renamed`) };
        const updated = await stagedCall(root, 'update_draft', args);
        const { data: after } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
        await track(draftId);
        asDraft[side] = {
          draftId,
          messageIdBefore: messageId,
          'Gmail users.drafts.get format=full as created, MIME parts': partTable(before.message?.payload),
          'served get_draft': servedDraft,
          'served get_message': servedMessage,
          'staged reads (not served), called directly': stagedReads,
          'staged update_draft with only `subject` (not served), called directly': {
            request: args,
            result: updated,
          },
          messageIdAfter: after.message?.id,
          'Gmail users.drafts.get format=full afterwards, MIME parts': partTable(after.message?.payload),
          'text/plain in the draft afterwards': await plainOf(after.message?.id ?? '', after.message?.payload),
        };
      }
      s10[variant.key] = { sent: variant.describes, 'as an inserted message': asMessage, 'as a draft, one per checkout': asDraft };
    }
    record('S10 a stored body inside a part with an attachment disposition: what Gmail returns, the staged reads, and the staged update_draft with only `subject`', s10);
  }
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
  const { data: leftMessages } = await gmail.users.messages.list({
    userId: 'me',
    q: query,
    includeSpamTrash: true,
  });
  record('cleanup: everything this pass created, deleted and confirmed gone', {
    cleanup,
    [`drafts still matching ${query}`]: leftDrafts.drafts?.length ?? 0,
    [`messages still matching ${query} (spam and trash included)`]:
      leftMessages.messages?.length ?? 0,
  });
  await HEAD.close();
  await BASE.close();
  await PREV?.close();
  writeFileSync(
    outArg,
    `${redact(JSON.stringify({ issue: 446, runId, capturedAt: new Date().toISOString(), steps: log }, null, 2))}\n`,
  );
}
