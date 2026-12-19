import type { chat_v1 } from '@googleapis/chat';
import type { AnyOperation } from '../../lib/operation.js';
import { add_membership } from './add_membership/index.js';
import { add_reaction } from './add_reaction/index.js';
import { list_memberships } from './list_memberships/index.js';
import { list_messages } from './list_messages/index.js';
import { mark_as_read } from './mark_as_read/index.js';
import { mark_as_unread } from './mark_as_unread/index.js';
import { remove_membership } from './remove_membership/index.js';
import { search_messages } from './search_messages/index.js';
import { send_message } from './send_message/index.js';
import { update_membership } from './update_membership/index.js';

export const tools = {
  list_messages,
  search_messages,
  send_message,
  add_reaction,
  list_memberships,
  add_membership,
  update_membership,
  remove_membership,
  mark_as_read,
  mark_as_unread,
} satisfies Record<string, AnyOperation<chat_v1.Chat>>;
