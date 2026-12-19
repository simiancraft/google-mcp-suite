// Supplement to the live pass for issue #446: what Gmail returns at format=metadata for a
// draft whose HTML body is stored behind an attachmentId. This is the response the MINIMAL and
// METADATA_ONLY views of get_message and get_draft are built from.
//
// Usage: GOOGLE_MCP_ACCOUNT=<a test account> bun metadata-format-live-04c4f3d.ts <head checkout> <out.json>
//
// Pairwise: one draft, created here with users.drafts.create, read, permanently deleted with
// users.drafts.delete, and confirmed gone. The account's address is not written.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const head = resolve(process.argv[2] ?? '');
const outArg = process.argv[3] ?? '';
const { gmail: gmailApi } = await import(Bun.resolveSync('@googleapis/gmail', head));
const { authorizedClient } = await import(`${head}/src/auth/oauth.ts`);
const gmail = gmailApi({ version: 'v1', auth: await authorizedClient(process.env['GOOGLE_MCP_ACCOUNT']) });
// biome-ignore lint/suspicious/noExplicitAny: a proof script over untyped API results
type Any = any;

const runId = Date.now().toString(36);
const line = (i: number) => `<p>metadata probe line ${String(i).padStart(6, '0')}: naïve café, 日本語, ✓ stored-body proof</p>`;
let html = '';
for (let i = 1; Buffer.byteLength(html) < 1_250_000; i++) html += `${line(i)}\r\n`;
const rfc822 = [
  'From: Proof Sender <sender-446@example.com>',
  'To: Proof Recipient <recipient-446@example.com>',
  `Subject: issue-446-proof ${runId} metadata format`,
  'MIME-Version: 1.0',
  'Content-Type: multipart/alternative; boundary="b446meta"',
  '',
  '--b446meta',
  'Content-Type: text/plain; charset=UTF-8',
  '',
  'small plain body',
  '--b446meta',
  'Content-Type: text/html; charset=UTF-8',
  'Content-Transfer-Encoding: base64',
  '',
  Buffer.from(html).toString('base64').replace(/.{76}/g, '$&\r\n'),
  '--b446meta--',
  '',
].join('\r\n');

const shape = (part: Any): Any =>
  part && {
    mimeType: part.mimeType ?? '(absent)',
    headerNames: (part.headers ?? []).map((header: Any) => header.name),
    body: part.body
      ? { size: part.body.size, data: part.body.data ? 'present' : 'none', attachmentId: part.body.attachmentId ? 'present' : 'none' }
      : '(absent)',
    parts: part.parts ? part.parts.map(shape) : '(absent)',
  };
const gone = async (kind: 'drafts' | 'messages', id: string) => {
  try {
    await gmail.users[kind].get({ userId: 'me', id, format: 'minimal' });
    return 'STILL PRESENT';
  } catch (error) {
    return `gone (HTTP ${(error as Any).code ?? (error as Any).status})`;
  }
};

const { data: created } = await gmail.users.drafts.create({
  userId: 'me',
  requestBody: { message: { raw: Buffer.from(rfc822).toString('base64url') } },
});
const draftId = created.id ?? '';
const messageId = created.message?.id ?? '';
const out: Any = { issue: 446, runId, capturedAt: new Date().toISOString(), draftId, messageId };
try {
  const full = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
  const draftMeta = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'metadata' });
  const messageMeta = await gmail.users.messages.get({ userId: 'me', id: messageId, format: 'metadata' });
  out['users.drafts.get format=full, payload'] = shape(full.data.message?.payload);
  out['users.drafts.get format=metadata, payload'] = shape(draftMeta.data.message?.payload);
  out['users.messages.get format=metadata, payload'] = shape(messageMeta.data.payload);
} finally {
  await gmail.users.drafts.delete({ userId: 'me', id: draftId });
  out.cleanup = { draft: await gone('drafts', draftId), message: await gone('messages', messageId) };
  const q = `subject:"issue-446-proof ${runId}"`;
  const { data: d } = await gmail.users.drafts.list({ userId: 'me', q });
  const { data: m } = await gmail.users.messages.list({ userId: 'me', q, includeSpamTrash: true });
  out.cleanup[`still matching ${q}`] = { drafts: d.drafts?.length ?? 0, messages: m.messages?.length ?? 0 };
  writeFileSync(outArg, `${JSON.stringify(out, null, 2)}\n`);
  console.log(JSON.stringify(out, null, 2));
}
