import type { gmail_v1 } from '@googleapis/gmail';
import type { AnyOperation } from '../../lib/operation.js';
import { apply_sensitive_message_label } from './apply_sensitive_message_label/index.js';
import { apply_sensitive_thread_label } from './apply_sensitive_thread_label/index.js';
import { create_draft } from './create_draft/index.js';
import { create_filter } from './create_filter/index.js';
import { create_label } from './create_label/index.js';
import { forward } from './forward/index.js';
import { get_draft } from './get_draft/index.js';
import { get_message } from './get_message/index.js';
import { get_thread } from './get_thread/index.js';
import { label_message } from './label_message/index.js';
import { label_thread } from './label_thread/index.js';
import { list_drafts } from './list_drafts/index.js';
import { list_filters } from './list_filters/index.js';
import { list_labels } from './list_labels/index.js';
import { mark_message_spam } from './mark_message_spam/index.js';
import { mark_thread_spam } from './mark_thread_spam/index.js';
import { reply } from './reply/index.js';
import { search_threads } from './search_threads/index.js';
import { send_message } from './send_message/index.js';
import { trash_message } from './trash_message/index.js';
import { trash_thread } from './trash_thread/index.js';
import { unlabel_message } from './unlabel_message/index.js';
import { unlabel_thread } from './unlabel_thread/index.js';
import { unmark_message_spam } from './unmark_message_spam/index.js';
import { unmark_thread_spam } from './unmark_thread_spam/index.js';
import { untrash_message } from './untrash_message/index.js';
import { untrash_thread } from './untrash_thread/index.js';
import { update_draft } from './update_draft/index.js';
import { update_label } from './update_label/index.js';
import { update_message_labels } from './update_message_labels/index.js';

/**
 * The tool registry: keys are the wire tool names. Each tool is imported from
 * its folder's handler and spread in here; the server lists and dispatches this.
 */
export const tools = {
  search_threads,
  get_thread,
  get_message,
  list_drafts,
  get_draft,
  create_draft,
  update_draft,
  send_message,
  reply,
  forward,
  list_labels,
  create_label,
  update_label,
  label_message,
  update_message_labels,
  label_thread,
  unlabel_message,
  unlabel_thread,
  apply_sensitive_message_label,
  apply_sensitive_thread_label,
  trash_message,
  untrash_message,
  trash_thread,
  untrash_thread,
  mark_message_spam,
  unmark_message_spam,
  mark_thread_spam,
  unmark_thread_spam,
  create_filter,
  list_filters,
} satisfies Record<string, AnyOperation<gmail_v1.Gmail>>;
