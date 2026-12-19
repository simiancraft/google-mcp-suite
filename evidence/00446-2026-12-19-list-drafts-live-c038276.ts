// Live supplement for issue #446: list_drafts on a draft with the S8 case i shape (an unnamed
// text/plain with Content-Disposition: attachment, then a 1.25 MB text/plain body).
//
// Usage: GOOGLE_MCP_ACCOUNT=<a test account> bun list-drafts-live-c038276.ts <out.json> <checkout> [<checkout> ...]
//
// Each checkout must be installed and built. The last checkout is the one under proof. One
// draft is created with users.drafts.create (raw RFC 822), each checkout's server
// (`node <checkout>/dist/gmail/index.js`, MCP stdio) is asked for list_drafts with
// DRAFT_VIEW_FULL, and the draft is permanently deleted and confirmed gone. The first page of
// the unfiltered list is used, so the result does not wait on Gmail's search index. The
// account's address is replaced with <account>; its label is not written. Test account only.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [outArg, ...rootArgs] = process.argv.slice(2);
if (!outArg || !rootArgs.length) throw new Error('usage: list-drafts-live-c038276.ts <out.json> <checkout> [<checkout> ...]');
const roots = rootArgs.map((root) => resolve(root));
const head = roots.at(-1) as string;
const account = process.env['GOOGLE_MCP_ACCOUNT'];
if (!account) throw new Error('GOOGLE_MCP_ACCOUNT must name the account');

// biome-ignore lint/suspicious/noExplicitAny: a proof script over untyped wire results
type Any = any;
const from = (root: string, spec: string) => import(Bun.resolveSync(spec, root));
const { Client } = await from(head, '@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = await from(head, '@modelcontextprotocol/sdk/client/stdio.js');
const { gmail: gmailApi } = await from(head, '@googleapis/gmail');
const { authorizedClient } = await import(`${head}/src/auth/oauth.ts`);
const gmail = gmailApi({ version: 'v1', auth: await authorizedClient(account) });
const { data: profile } = await gmail.users.getProfile({ userId: 'me' });
const address: string = profile.emailAddress ?? '';
const redact = (text: string) => (address ? text.split(address).join('<account>') : text);
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const rev = (root: string) =>
  execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

const runId = Date.now().toString(36);
const lines: string[] = [];
for (let i = 1, size = 0; size < 1_250_000; i++) {
  const line = `S10 body line ${String(i).padStart(6, '0')}: naïve café, 日本語, ✓ stored-body proof`;
  lines.push(line);
  size += Buffer.byteLength(line) + 1;
}
const bigBody = lines.join('\r\n');
const b64 = (value: string) => Buffer.from(value).toString('base64').replace(/.{76}/g, '$&\r\n');
const TEXT = 'Content-Type: text/plain; charset=UTF-8';
const part = (headers: string[], content: string) =>
  [...headers, 'Content-Transfer-Encoding: base64', '', b64(content)].join('\r\n');
const boundary = `issue446${runId}S10`;
const subject = `issue-446-proof ${runId} S10 disposition only then stored body`;
const raw = [
  'From: Proof Sender <sender-446@example.com>',
  'To: Proof Recipient <recipient-446@example.com>',
  `Subject: ${subject}`,
  'MIME-Version: 1.0',
  `Content-Type: multipart/mixed; boundary="${boundary}"`,
  '',
  `--${boundary}`,
  part([TEXT, 'Content-Disposition: attachment'], 'S10 DISPOSED TEXT'),
  `--${boundary}`,
  part([TEXT], bigBody),
  `--${boundary}--`,
  '',
].join('\r\n');

const view = (entry: Any) => ({
  subject: entry.subject,
  plaintextBody:
    entry.plaintextBody === undefined
      ? 'absent'
      : entry.plaintextBody.length <= 200
        ? entry.plaintextBody
        : {
            characters: entry.plaintextBody.length,
            sha256: sha(entry.plaintextBody),
            identicalToTheTextSent: entry.plaintextBody === bigBody,
          },
  htmlBody: entry.htmlBody === undefined ? 'absent' : `${entry.htmlBody.length} characters`,
  attachmentIds: entry.attachmentIds ? `${entry.attachmentIds.length} id(s)` : 'absent',
});

const out: Any = { issue: 446, runId, account: 'a dedicated test account', sent: { 'second part': { characters: bigBody.length, sha256: sha(bigBody) } } };
const { data: created } = await gmail.users.drafts.create({
  userId: 'me',
  requestBody: { message: { raw: Buffer.from(raw).toString('base64url') } },
});
const draftId = created.id ?? '';
const messageId = created.message?.id ?? '';
try {
  const { data: full } = await gmail.users.drafts.get({ userId: 'me', id: draftId, format: 'full' });
  out['Gmail users.drafts.get format=full, MIME parts'] = (full.message?.payload?.parts ?? []).map((item: Any) => ({
    partId: item.partId,
    mimeType: item.mimeType,
    filename: item.filename ?? '',
    contentDisposition:
      item.headers?.find((header: Any) => header.name?.toLowerCase() === 'content-disposition')?.value ?? 'none',
    bodySize: item.body?.size,
    data: item.body?.data ? 'in place' : 'none',
    attachmentId: item.body?.attachmentId ? `${item.body.attachmentId.length} characters` : 'none',
  }));
  out.results = {};
  for (const root of roots) {
    const transport = new StdioClientTransport({
      command: 'node',
      args: [`${root}/dist/gmail/index.js`],
      env: { ...process.env, GOOGLE_MCP_ACCOUNT: account },
    });
    const client = new Client({ name: 'issue-446-proof', version: '0' });
    await client.connect(transport);
    const call = async (name: string, args: Any) => {
      const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 300_000 });
      if (result.isError) throw new Error(`${name}: ${result.content?.[0]?.text}`);
      return result.structuredContent as Any;
    };
    const listed = await call('list_drafts', { view: 'DRAFT_VIEW_FULL' });
    const row = listed.drafts?.find((entry: Any) => entry.id === draftId);
    const got = await call('get_draft', { draftId });
    out.results[rev(root)] = {
      request: { list_drafts: { view: 'DRAFT_VIEW_FULL' }, get_draft: { draftId } },
      'list_drafts DRAFT_VIEW_FULL, this draft': row ? view(row) : `not on the first page of ${listed.drafts?.length ?? 0} drafts`,
      'get_draft, the same draft': view(got),
    };
    if (root === head) {
      const deleted = await call('delete_draft', { draftId }).then(
        () => 'ok',
        (error: Error) => redact(String(error.message)),
      );
      out.cleanup = { delete_draft: deleted };
    }
    await client.close();
  }
} finally {
  const gone = async (kind: 'drafts' | 'messages', id: string) => {
    try {
      await gmail.users[kind].get({ userId: 'me', id, format: 'minimal' });
      return 'STILL PRESENT';
    } catch (error) {
      return `gone (HTTP ${(error as Any).code ?? (error as Any).status})`;
    }
  };
  out.cleanup = {
    ...(out.cleanup ?? { delete_draft: 'not reached' }),
    draft: await gone('drafts', draftId),
    message: await gone('messages', messageId),
  };
  const query = `subject:"issue-446-proof ${runId}"`;
  const { data: leftDrafts } = await gmail.users.drafts.list({ userId: 'me', q: query });
  const { data: leftMessages } = await gmail.users.messages.list({ userId: 'me', q: query, includeSpamTrash: true });
  out.cleanup[`drafts still matching ${query}`] = leftDrafts.drafts?.length ?? 0;
  out.cleanup[`messages still matching ${query} (spam and trash included)`] = leftMessages.messages?.length ?? 0;
  out.draftId = draftId;
  out.capturedAt = new Date().toISOString();
  writeFileSync(outArg, `${redact(JSON.stringify(out, null, 2))}\n`);
  console.log(redact(JSON.stringify(out, null, 2)));
}
