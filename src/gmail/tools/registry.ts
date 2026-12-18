import type { gmail_v1 } from '@googleapis/gmail';
import type { AnyOperation } from '../../lib/operation.js';
import { apply_sensitive_message_label } from './apply_sensitive_message_label/index.js';
import { apply_sensitive_thread_label } from './apply_sensitive_thread_label/index.js';
import { create_draft } from './create_draft/index.js';
import { create_label } from './create_label/index.js';
import { forward } from './forward/index.js';
import { get_thread } from './get_thread/index.js';
import { label_message } from './label_message/index.js';
import { label_thread } from './label_thread/index.js';
import { list_drafts } from './list_drafts/index.js';
import { list_labels } from './list_labels/index.js';
import { mark_message_spam } from './mark_message_spam/index.js';
import { mark_thread_spam } from './mark_thread_spam/index.js';
import { reply } from './reply/index.js';
import { search_threads } from './search_threads/index.js';
import { unlabel_message } from './unlabel_message/index.js';
import { unlabel_thread } from './unlabel_thread/index.js';
import { unmark_message_spam } from './unmark_message_spam/index.js';
import { unmark_thread_spam } from './unmark_thread_spam/index.js';
import { update_message_labels } from './update_message_labels/index.js';

/**
 * The tool registry: keys are the wire tool names. Each tool is imported from
 * its folder's handler and spread in here; the server lists and dispatches this.
 */
export const tools = {
  search_threads,
  get_thread,
  list_drafts,
  create_draft,
  reply,
  forward,
  list_labels,
  create_label,
  label_message,
  update_message_labels,
  label_thread,
  unlabel_message,
  unlabel_thread,
  apply_sensitive_message_label,
  apply_sensitive_thread_label,
  mark_message_spam,
  unmark_message_spam,
  mark_thread_spam,
  unmark_thread_spam,
} satisfies Record<string, AnyOperation<gmail_v1.Gmail>>;
