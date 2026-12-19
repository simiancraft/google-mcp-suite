// usage: node 00457-2026-12-19-live-pass-2.mjs <head-checkout> <out.json>
// Supplement to live-pass.mjs: RAW reads on body-only mail, and the reply and signature inputs of
// send_message. Same rules: the head server over stdio, self-addressed mail this pass creates and deletes.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { connect } from './00457-2026-12-19-mcp-stdio.mjs';

const [headDir, out] = process.argv.slice(2);
const tag = `proof-303-${Date.now()}`;
const head = await connect(`${headDir}/dist/gmail/index.js`, 'agents');
const steps = [];
const checks = [];
let self = '';
async function call(name, args, note) {
  const result = await head.call(name, args);
  const error = result.isError ? result.content[0].text : undefined;
  steps.push({ n: steps.length + 1, server: 'head', operation: name, arguments: args, ...(note ? { note } : {}), ...(error ? { error } : { result: result.structuredContent }) });
  console.log(`#${steps.length} head ${name} ${error ? `ERROR ${error.slice(0, 160).replace(/\n/g, ' ')}` : 'ok'}`);
  return { ok: !error, error, data: result.structuredContent };
}
function check(claim, pass, detail) {
  checks.push({ claim, pass: !!pass, step: steps.length, ...(detail === undefined ? {} : { detail }) });
  console.log(`   ${pass ? 'PASS' : 'FAIL'} ${claim}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
}
const keys = (o) => Object.keys(o ?? {}).sort();
const made = { drafts: [], messages: [] };
let totalBefore;
try {
  const profile = await call('get_profile', {});
  self = profile.data.emailAddress;
  totalBefore = profile.data.messagesTotal;
  const m1 = await call('send_message', { to: [self], subject: `${tag} body only`, body: 'plain only' }, 'body-only message to the account itself');
  made.messages.push(m1.data.id);
  const raw = await call('get_message', { messageId: m1.data.id, messageFormat: 'RAW' });
  steps[steps.length - 1].result = raw.ok ? { keys: keys(raw.data), rawLength: raw.data.raw?.length, rawContainsSubject: (raw.data.raw ?? '').includes(`${tag} body only`) || Buffer.from(raw.data.raw ?? '', 'base64').toString().includes(`${tag} body only`) } : undefined;
  check('get_message RAW returns raw MIME for a body-only message', raw.ok && typeof raw.data.raw === 'string' && raw.data.raw.length > 0, raw.ok ? steps[steps.length - 1].result : raw.error);
  const inThread = await call('send_message', { to: [self], subject: `Re: ${tag} body only`, body: 'reply by thread', replyThreadId: m1.data.threadId }, 'replyThreadId');
  if (inThread.ok) made.messages.push(inThread.data.id);
  check('send_message with replyThreadId lands in that thread', inThread.ok && inThread.data.threadId === m1.data.threadId, inThread.error ?? { threadId: inThread.data.threadId });
  const toMessage = await call('send_message', { to: [self], subject: `Re: ${tag} body only`, body: 'reply by message', replyToMessageId: m1.data.id }, 'replyToMessageId');
  if (toMessage.ok) made.messages.push(toMessage.data.id);
  check('send_message with replyToMessageId lands in the same thread', toMessage.ok && toMessage.data.threadId === m1.data.threadId, toMessage.error ?? { threadId: toMessage.data.threadId });
  const both = await call('send_message', { to: [self], body: 'x', replyThreadId: m1.data.threadId, replyToMessageId: m1.data.id }, 'rejection: two reply targets');
  check('send_message rejects two reply targets', !both.ok && /Specify only one reply target/.test(both.error), both.error);
  const draftPlus = await call('send_message', { draftId: 'r-0', replyThreadId: m1.data.threadId }, 'rejection: draftId with a reply target');
  check('send_message rejects draftId with a reply target', !draftPlus.ok && /A draft cannot take attachments or a new reply target/.test(draftPlus.error), draftPlus.error);
  const signed = await call('send_message', { to: [self], subject: `${tag} signature`, body: 'with signature flag', includeSignature: true }, 'includeSignature true');
  if (signed.ok) made.messages.push(signed.data.id);
  check('send_message accepts includeSignature', signed.ok && JSON.stringify(keys(signed.data)) === JSON.stringify(['id', 'threadId', 'viewUrl']), signed.error ?? keys(signed.data));
  const draft = await call('create_draft', { to: [self], subject: `${tag} raw draft`, body: 'draft plain only' }, 'antecedent for get_draft RAW');
  made.drafts.push(draft.data.id);
  for (const messageFormat of ['MINIMAL', 'METADATA_ONLY', 'RAW']) {
    const r = await call('get_draft', { draftId: draft.data.id, messageFormat });
    steps[steps.length - 1].result = r.ok ? { keys: keys(r.data), ...(r.data.raw ? { rawLength: r.data.raw.length } : {}) } : undefined;
    check(`get_draft accepts ${messageFormat}${messageFormat === 'RAW' ? ' and returns raw' : ''}`, r.ok && (messageFormat !== 'RAW' || typeof r.data.raw === 'string'), r.ok ? keys(r.data) : r.error);
  }
} catch (error) {
  steps.push({ n: steps.length + 1, fatal: String(error?.stack ?? error) });
  console.log(`FATAL ${error?.stack ?? error}`);
} finally {
  for (const draftId of made.drafts) {
    await call('delete_draft', { draftId }, 'cleanup');
    const gone = await call('get_draft', { draftId }, 'confirm gone');
    check(`cleanup: draft ${draftId} is gone`, !gone.ok, gone.error);
  }
  for (const messageId of made.messages) {
    await call('delete_message', { messageId }, 'cleanup');
    const gone = await call('get_message', { messageId, messageFormat: 'MINIMAL' }, 'confirm gone');
    check(`cleanup: message ${messageId} is gone`, !gone.ok, gone.error);
  }
  const after = await call('get_profile', {}, 'message total after cleanup');
  check('cleanup: the mailbox message total equals the total before the pass', after.data?.messagesTotal === totalBefore, { before: totalBefore, after: after.data?.messagesTotal });
  head.close();
  const failed = checks.filter((c) => !c.pass);
  const report = { headCommit: execFileSync('git', ['-C', headDir, 'rev-parse', 'HEAD']).toString().trim(), bin: 'dist/gmail/index.js over stdio', account: 'the dedicated test account (address redacted as self@redacted.example)', tag, capturedAt: new Date().toISOString(), summary: { steps: steps.length, checks: checks.length, passed: checks.length - failed.length, failed: failed.length }, checks, steps };
  let text = JSON.stringify(report, null, 2);
  if (self) text = text.split(self).join('self@redacted.example');
  writeFileSync(out, `${text}\n`);
  console.log(`\n${checks.length - failed.length} of ${checks.length} checks passed; ${steps.length} steps`);
  process.exit(failed.length ? 1 : 0);
}
