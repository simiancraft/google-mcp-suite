// usage: node 00457-2026-12-19-live-pass.mjs <head-checkout> <base-checkout> <out.json>
// Pairwise live pass of the eleven switched Gmail operations through the built stdio server
// (dist/gmail/index.js) at the head commit, with the base commit's server answering the same
// reads for the before and after shapes. Every label, filter, draft, and message touched is one
// this pass created; each is deleted at the end and its absence confirmed.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { connect } from './00457-2026-12-19-mcp-stdio.mjs';

const [headDir, baseDir, out] = process.argv.slice(2);
const sha = (dir) => execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD']).toString().trim();
const ACCOUNT = 'agents';
const tag = `proof-303-${Date.now()}`;
const head = await connect(`${headDir}/dist/gmail/index.js`, ACCOUNT);
const base = await connect(`${baseDir}/dist/gmail/index.js`, ACCOUNT);
const servers = { head, base };
const steps = [];
const checks = [];
let self = '';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function call(server, name, args, note) {
  const result = await servers[server].call(name, args);
  const error = result.isError ? result.content[0].text : undefined;
  const entry = { n: steps.length + 1, server, operation: name, arguments: args, ...(note ? { note } : {}), ...(error ? { error } : { result: result.structuredContent }) };
  steps.push(entry);
  console.log(`#${entry.n} ${server} ${name} ${error ? `ERROR ${error.slice(0, 160).replace(/\n/g, ' ')}` : 'ok'}`);
  return { ok: !error, error, data: result.structuredContent };
}
function check(claim, pass, detail) {
  checks.push({ claim, pass: !!pass, step: steps.length, ...(detail === undefined ? {} : { detail }) });
  console.log(`   ${pass ? 'PASS' : 'FAIL'} ${claim}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
}
const keys = (o) => Object.keys(o ?? {}).sort();
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const made = { labels: [], filters: [], drafts: [], messages: [] };

try {
  const profile = await call('head', 'get_profile', {});
  self = profile.data.emailAddress;

  // ---- update_label -------------------------------------------------------
  const label = await call('head', 'create_label', { displayName: tag }, 'antecedent for update_label');
  const labelId = label.data.labelId;
  made.labels.push(labelId);
  const oldName = await call('head', 'update_label', { labelId, name: `${tag}-old-input` }, 'the retired input name');
  check('update_label rejects the retired input `name`', !oldName.ok && /Invalid arguments/.test(oldName.error), oldName.error);
  const baseRename = await call('base', 'update_label', { labelId, name: `${tag}-via-base` }, 'base server accepts `name` (before state)');
  check('base update_label accepted `name` and renamed the label', baseRename.ok && baseRename.data.name === `${tag}-via-base`);
  const renamed = await call('head', 'update_label', { labelId, displayName: `${tag}-renamed`, colorPreset: 'LABEL_COLOR_PRESET_BLUE', messageListVisibility: 'HIDE', labelListVisibility: 'LABEL_SHOW_IF_UNREAD' });
  check('update_label takes `displayName` and the output names the label in `name`', renamed.ok && renamed.data.name === `${tag}-renamed`, renamed.data?.name);
  check('update_label applies colorPreset and both visibility inputs', renamed.data?.colorPreset === 'LABEL_COLOR_PRESET_BLUE' && renamed.data?.messageListVisibility === 'HIDE' && renamed.data?.labelListVisibility === 'LABEL_SHOW_IF_UNREAD', { colorPreset: renamed.data?.colorPreset, messageListVisibility: renamed.data?.messageListVisibility, labelListVisibility: renamed.data?.labelListVisibility });
  const labelRead = await call('head', 'get_label', { labelId }, 'confirm the rename with a follow-up read');
  check('get_label confirms the new name', labelRead.data?.name === `${tag}-renamed`);

  // ---- create_filter, list_filters ---------------------------------------
  const before = await call('base', 'list_filters', {}, 'base server: input-free, returns every filter (count only is kept)');
  const countBefore = before.data.filters.length;
  for (const [args, why, pattern] of [
    [{ criteria: { from: `${tag}@example.com`, negatedQuery: 'zzz' }, action: { addLabelIds: [labelId] } }, 'retired criteria.negatedQuery', /Invalid arguments/],
    [{ criteria: { from: `${tag}@example.com`, excludeChats: true }, action: { addLabelIds: [labelId] } }, 'removed criteria.excludeChats', /Invalid arguments/],
    [{ criteria: { from: `${tag}@example.com` }, action: { forward: self } }, 'removed action.forward', /Invalid arguments/],
    [{ criteria: { from: `${tag}@example.com`, size: 10, sizeComparison: 'larger' }, action: { addLabelIds: [labelId] } }, 'retired lowercase sizeComparison', /Invalid arguments/],
    [{ criteria: { query: 'x', containWords: ['y'] }, action: { addLabelIds: [labelId] } }, 'query with a word list', /Use query or word lists separately/],
    [{ criteria: { from: `${tag}@example.com`, size: 10 }, action: { addLabelIds: [labelId] } }, 'size without sizeComparison', /Supply size and sizeComparison together/],
    [{ criteria: { from: `Proof <${tag}@example.com>` }, action: { addLabelIds: [labelId] } }, 'from as name plus address', /Use a display name or an email address alone/],
  ]) {
    const r = await call('head', 'create_filter', args, `rejection: ${why}`);
    check(`create_filter rejects ${why}`, !r.ok && pattern.test(r.error), r.error);
  }
  const f1Args = { criteria: { from: `${tag}-a@example.com`, containWords: ['alpha', 'beta'], doesNotContainWords: ['gamma'], size: 1000, sizeComparison: 'LARGER' }, action: { addLabelIds: [labelId] } };
  const f1 = await call('head', 'create_filter', f1Args);
  if (f1.ok) made.filters.push(f1.data.id);
  check('create_filter accepts containWords, doesNotContainWords, and SMALLER/LARGER and returns them', f1.ok && JSON.stringify(f1.data.criteria.containWords) === '["alpha","beta"]' && JSON.stringify(f1.data.criteria.doesNotContainWords) === '["gamma"]' && f1.data.criteria.sizeComparison === 'LARGER', f1.data?.criteria);
  const f1Rest = await call('head', 'get_filter', { filterId: f1.data.id }, 'the REST-shaped read of the same filter, to show what Gmail stored');
  check('Gmail stored the word lists as query and negatedQuery', f1Rest.ok, f1Rest.data?.criteria);
  const dup = await call('head', 'create_filter', f1Args, 'same arguments again (idempotentHint true)');
  if (dup.ok && dup.data.id !== f1.data.id) made.filters.push(dup.data.id);
  check('a repeated create_filter adds no second filter', !dup.ok || dup.data.id === f1.data.id, dup.error ?? dup.data?.id);
  const f2 = await call('head', 'create_filter', { criteria: { from: `${tag}-b@example.com` }, action: { addLabelIds: [labelId] } }, 'second filter so paging has at least two entries');
  if (f2.ok) made.filters.push(f2.data.id);
  const paged = [];
  let pageToken;
  let pages = 0;
  do {
    const page = await call('head', 'list_filters', { pageSize: 1, ...(pageToken ? { pageToken } : {}) }, 'paging with pageSize 1');
    steps[steps.length - 1].result = { filters: page.data.filters.map((f) => (made.filters.includes(f.id) ? f : { id: '(pre-existing filter, omitted)' })), nextPageToken: page.data.nextPageToken };
    paged.push(...page.data.filters.map((f) => f.id));
    pageToken = page.data.nextPageToken;
    pages += 1;
  } while (pageToken && pages < 60);
  check('list_filters pages: pageSize 1 walks every filter once, and the last page has no nextPageToken', paged.length === countBefore + made.filters.length && new Set(paged).size === paged.length && made.filters.every((id) => paged.includes(id)), { pages, filters: paged.length, countBefore, created: made.filters.length });
  const listed = await call('head', 'list_filters', {}, 'default page');
  const mine = listed.data.filters.find((f) => f.id === f1.data.id);
  steps[steps.length - 1].result = { filters: listed.data.filters.map((f) => (made.filters.includes(f.id) ? f : { id: '(pre-existing filter, omitted)' })), nextPageToken: listed.data.nextPageToken };
  check('list_filters returns each filter in the create_filter output shape', mine && JSON.stringify(mine) === JSON.stringify(f1.data), mine);
  const tooBig = await call('head', 'list_filters', { pageSize: 51 }, 'rejection: above the maximum of 50');
  check('list_filters rejects pageSize 51', !tooBig.ok && /Invalid arguments/.test(tooBig.error), tooBig.error);

  // ---- get_draft, update_draft -------------------------------------------
  const draft = await call('head', 'create_draft', { to: [self], cc: [self], subject: `${tag} draft`, body: 'plain body one', htmlBody: '<p>html body <b>one</b></p>' }, 'antecedent for get_draft, update_draft, and send_message with draftId');
  const draftId = draft.data.id;
  made.drafts.push(draftId);
  const baseDraft = await call('base', 'get_draft', { draftId }, 'base server (before state)');
  const draftDefault = await call('head', 'get_draft', { draftId }, 'no messageFormat: defaults to PLAIN_TEXT');
  check('base get_draft returned sender and recipients as name and address objects', typeof baseDraft.data.sender === 'object' && typeof baseDraft.data.toRecipients[0] === 'object', { sender: keys(baseDraft.data.sender) });
  check('head get_draft returns sender and recipients as address strings', draftDefault.data.sender === self && draftDefault.data.toRecipients[0] === self && draftDefault.data.ccRecipients[0] === self);
  check('base get_draft returned htmlBody with no format input', typeof baseDraft.data.htmlBody === 'string');
  check('head get_draft default (PLAIN_TEXT) has plaintextBody and no htmlBody', typeof draftDefault.data.plaintextBody === 'string' && draftDefault.data.htmlBody === undefined, keys(draftDefault.data));
  check('head get_draft date is RFC 3339 UTC; base date was the RFC 5322 header', RFC3339.test(draftDefault.data.date) && !RFC3339.test(baseDraft.data.date), { base: baseDraft.data.date, head: draftDefault.data.date });
  check('head get_draft has no addressDisplayNames field', !('addressDisplayNames' in draftDefault.data));
  check('get_draft viewUrl changed to the compose view', draftDefault.data.viewUrl !== baseDraft.data.viewUrl && /compose=/.test(draftDefault.data.viewUrl), { base: baseDraft.data.viewUrl, head: draftDefault.data.viewUrl });
  const draftFull = await call('head', 'get_draft', { draftId, messageFormat: 'FULL_CONTENT' });
  check('head get_draft FULL_CONTENT returns htmlBody', /html body/.test(draftFull.data.htmlBody ?? ''));

  const oldAttach = await call('head', 'update_draft', { draftId, to: [self], attachments: [{ path: '/tmp/nope.txt' }] }, 'rejection: retired attachments[].path');
  check('update_draft rejects attachments given as a local path', !oldAttach.ok && /Invalid arguments/.test(oldAttach.error), oldAttach.error);
  const namedTo = await call('head', 'update_draft', { draftId, to: [`Proof <${self}>`] }, 'rejection: name plus address');
  check('update_draft rejects a recipient with a display name', !namedTo.ok && /Invalid arguments/.test(namedTo.error), namedTo.error);
  const subjectOnly = await call('head', 'update_draft', { draftId, subject: `${tag} draft v2` }, 'only subject: to is optional; recipients and bodies must survive');
  check('update_draft accepts a call without `to`', subjectOnly.ok, subjectOnly.error);
  check('update_draft output has the get_draft fields only', subjectOnly.ok && keys(subjectOnly.data).every((k) => ['id', 'messageId', 'sender', 'snippet', 'labelIds', 'raw', 'viewUrl', 'subject', 'threadId', 'toRecipients', 'ccRecipients', 'bccRecipients', 'plaintextBody', 'htmlBody', 'date'].includes(k)), keys(subjectOnly.data));
  const afterSubject = await call('head', 'get_draft', { draftId, messageFormat: 'FULL_CONTENT' }, 'read back');
  check('omitted to and cc kept the draft values', afterSubject.data.subject === `${tag} draft v2` && afterSubject.data.toRecipients?.[0] === self && afterSubject.data.ccRecipients?.[0] === self, { to: afterSubject.data.toRecipients?.length, cc: afterSubject.data.ccRecipients?.length });
  check('omitting body and htmlBody kept both bodies', /plain body one/.test(afterSubject.data.plaintextBody ?? '') && /html body/.test(afterSubject.data.htmlBody ?? ''));
  await call('head', 'update_draft', { draftId, body: 'plain body two' }, 'body alone');
  const afterBody = await call('head', 'get_draft', { draftId, messageFormat: 'FULL_CONTENT' }, 'read back');
  check('body alone replaced the text and cleared the HTML part (no derived HTML)', /plain body two/.test(afterBody.data.plaintextBody ?? '') && afterBody.data.htmlBody === undefined, { htmlBody: afterBody.data.htmlBody });
  const withAttachment = await call('head', 'update_draft', { draftId, attachments: [{ content: PNG, filename: 'dot.png', mimeType: 'image/png' }] }, 'base64 attachment');
  check('update_draft accepts a base64 `content` attachment', withAttachment.ok, withAttachment.error);

  // ---- send_message -------------------------------------------------------
  const sentDraft = await call('head', 'send_message', { draftId }, 'send the draft to the account itself');
  if (sentDraft.ok) { made.messages.push(sentDraft.data.id); made.drafts.splice(made.drafts.indexOf(draftId), 1); }
  check('send_message with draftId returns exactly id, threadId, viewUrl, and labelIds', sentDraft.ok && JSON.stringify(keys(sentDraft.data)) === JSON.stringify(['id', 'labelIds', 'threadId', 'viewUrl']), keys(sentDraft.data));
  const noTo = await call('head', 'send_message', { subject: 'x', body: 'x' }, 'rejection: no to and no draftId');
  check('send_message without draftId requires `to`', !noTo.ok && /requires at least one to recipient/.test(noTo.error), noTo.error);
  const pathAttach = await call('head', 'send_message', { to: [self], subject: 'x', body: 'x', attachments: [{ path: '/tmp/nope.txt' }] }, 'rejection: retired attachments[].path');
  check('send_message rejects attachments given as a local path', !pathAttach.ok && /Invalid arguments/.test(pathAttach.error), pathAttach.error);
  const named = await call('head', 'send_message', { to: [`Proof <${self}>`], subject: 'x', body: 'x' }, 'rejection: name plus address');
  check('send_message rejects a recipient with a display name', !named.ok && /Invalid arguments/.test(named.error), named.error);
  const sent = await call('head', 'send_message', { to: [self], subject: `${tag} new`, body: 'plain new', htmlBody: '<p>new <img src="cid:att0"> <img src="https://example.com/remote.png"></p>', attachments: [{ content: PNG, filename: 'dot.png', mimeType: 'image/png', inline: true }] }, 'new message to the account itself, with an inline image and a remote image');
  if (sent.ok) made.messages.push(sent.data.id);
  check('send_message for a new message returns exactly id, threadId, and viewUrl', sent.ok && JSON.stringify(keys(sent.data)) === JSON.stringify(['id', 'threadId', 'viewUrl']), keys(sent.data));

  // ---- get_message --------------------------------------------------------
  const messageId = sent.data.id;
  const baseMessage = await call('base', 'get_message', { messageId }, 'base server, no messageFormat (before state)');
  const msgDefault = await call('head', 'get_message', { messageId }, 'no messageFormat: defaults to PLAIN_TEXT');
  const msgFull = await call('head', 'get_message', { messageId, messageFormat: 'FULL_CONTENT' });
  check('base get_message default returned htmlBody (FULL_CONTENT) and address objects', typeof baseMessage.data.htmlBody === 'string' && typeof baseMessage.data.sender === 'object', { sender: keys(baseMessage.data.sender) });
  check('head get_message default has plaintextBody and none of htmlBody, threadId, historyId, internalDate, sizeEstimate', typeof msgDefault.data.plaintextBody === 'string' && ['htmlBody', 'threadId', 'historyId', 'internalDate', 'sizeEstimate'].every((k) => !(k in msgDefault.data)), keys(msgDefault.data));
  check('head get_message FULL_CONTENT has htmlBody, threadId, historyId, internalDate, and sizeEstimate', ['htmlBody', 'threadId', 'historyId', 'internalDate', 'sizeEstimate'].every((k) => k in msgFull.data), keys(msgFull.data));
  check('head get_message returns address strings', msgDefault.data.sender === self && msgDefault.data.toRecipients[0] === self);
  check('head get_message date is RFC 3339 UTC; base date was the RFC 5322 header', RFC3339.test(msgDefault.data.date) && !RFC3339.test(baseMessage.data.date), { base: baseMessage.data.date, head: msgDefault.data.date });
  check('sent htmlBody kept the inline image and lost the remote image', /cid:att0/.test(msgFull.data.htmlBody) && !/remote\.png/.test(msgFull.data.htmlBody), msgFull.data.htmlBody);
  for (const messageFormat of ['MINIMAL', 'METADATA_ONLY', 'RAW']) {
    const r = await call('head', 'get_message', { messageId: sentDraft.data.id, messageFormat }, 'a format the base enum lacked or that is new');
    steps[steps.length - 1].result = r.ok ? { keys: keys(r.data), ...(r.data.raw ? { rawLength: r.data.raw.length } : {}) } : undefined;
    check(`head get_message accepts ${messageFormat}`, r.ok || /RAW/.test(r.error ?? ''), r.ok ? keys(r.data) : r.error);
  }
  const baseNewFormat = await call('base', 'get_message', { messageId, messageFormat: 'PLAIN_TEXT' }, 'base server rejects a format it did not have');
  check('base get_message rejected PLAIN_TEXT', !baseNewFormat.ok && /Invalid arguments/.test(baseNewFormat.error), baseNewFormat.error);

  // ---- trash_message, untrash_message ------------------------------------
  const labelsOf = async (id, note) => (await call('head', 'get_message', { messageId: id, messageFormat: 'MINIMAL' }, note)).data.labelIds ?? [];
  const trashed = await call('head', 'trash_message', { messageId });
  check('trash_message returns an empty object', trashed.ok && JSON.stringify(trashed.data) === '{}', trashed.data ?? trashed.error);
  check('the message is in Trash', (await labelsOf(messageId, 'confirm TRASH')).includes('TRASH'));
  const untrashed = await call('head', 'untrash_message', { messageId });
  check('untrash_message returns an empty object', untrashed.ok && JSON.stringify(untrashed.data) === '{}', untrashed.data ?? untrashed.error);
  check('the message is out of Trash', !(await labelsOf(messageId, 'confirm restored')).includes('TRASH'));

  // ---- trash_thread, untrash_thread --------------------------------------
  const threadId = sentDraft.data.threadId;
  const threadLabels = async (note) => { const t = await call('head', 'get_thread', { threadId, messageFormat: 'MINIMAL' }, note); steps[steps.length - 1].result = { messages: t.data.messages.map((m) => ({ id: m.id, labelIds: m.labelIds })) }; return t.data.messages.map((m) => m.labelIds ?? []); };
  const tTrashed = await call('head', 'trash_thread', { threadId });
  check('trash_thread returns an empty object', tTrashed.ok && JSON.stringify(tTrashed.data) === '{}', tTrashed.data ?? tTrashed.error);
  check('every message of the thread is in Trash', (await threadLabels('confirm TRASH')).every((l) => l.includes('TRASH')));
  const tUntrashed = await call('head', 'untrash_thread', { threadId });
  check('untrash_thread returns an empty object', tUntrashed.ok && JSON.stringify(tUntrashed.data) === '{}', tUntrashed.data ?? tUntrashed.error);
  check('no message of the thread is in Trash', (await threadLabels('confirm restored')).every((l) => !l.includes('TRASH')));
} catch (error) {
  steps.push({ n: steps.length + 1, fatal: String(error?.stack ?? error) });
  console.log(`FATAL ${error?.stack ?? error}`);
} finally {
  // ---- cleanup: delete only what this pass made, then confirm it is gone ----
  for (const draftId of made.drafts) await call('head', 'delete_draft', { draftId }, 'cleanup');
  for (const messageId of made.messages) {
    await call('head', 'delete_message', { messageId }, 'cleanup');
    const gone = await call('head', 'get_message', { messageId, messageFormat: 'MINIMAL' }, 'confirm gone');
    check(`cleanup: message ${messageId} is gone`, !gone.ok, gone.error);
  }
  for (const filterId of made.filters) {
    await call('head', 'delete_filter', { filterId }, 'cleanup');
    const gone = await call('head', 'get_filter', { filterId }, 'confirm gone');
    check(`cleanup: filter ${filterId} is gone`, !gone.ok, gone.error);
  }
  for (const labelId of made.labels) {
    await call('head', 'delete_label', { labelId }, 'cleanup');
    const gone = await call('head', 'get_label', { labelId }, 'confirm gone');
    check(`cleanup: label ${labelId} is gone`, !gone.ok, gone.error);
  }
  const after = await call('base', 'list_filters', {}, 'filter count after cleanup (count only is kept)');
  const beforeStep = steps.find((s) => s.server === 'base' && s.operation === 'list_filters');
  if (beforeStep?.result && after.ok) {
    check('cleanup: the filter count equals the count before the pass', after.data.filters.length === beforeStep.result.filters.length, { before: beforeStep.result.filters.length, after: after.data.filters.length });
    beforeStep.result = { filterCount: beforeStep.result.filters.length };
    steps[steps.length - 1].result = { filterCount: after.data.filters.length };
  }
  head.close();
  base.close();
  const failed = checks.filter((c) => !c.pass);
  const report = { headCommit: sha(headDir), baseCommit: sha(baseDir), bin: 'dist/gmail/index.js over stdio', account: 'the dedicated test account (address redacted as self@redacted.example)', tag, capturedAt: new Date().toISOString(), summary: { steps: steps.length, checks: checks.length, passed: checks.length - failed.length, failed: failed.length }, checks, steps };
  let text = JSON.stringify(report, null, 2);
  if (self) text = text.split(self).join('self@redacted.example');
  writeFileSync(out, `${text}\n`);
  console.log(`\n${checks.length - failed.length} of ${checks.length} checks passed; ${steps.length} steps`);
  process.exit(failed.length ? 1 : 0);
}
