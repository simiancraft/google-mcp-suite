import type { chat_v1 } from '@googleapis/chat';
import type { AnyOperation } from '../../lib/operation.js';
import { add_membership } from './add_membership/index.js';
import { list_memberships } from './list_memberships/index.js';
import { list_messages } from './list_messages/index.js';
import { search_messages } from './search_messages/index.js';

export const tools = {
  list_messages,
  search_messages,
  list_memberships,
  add_membership,
} satisfies Record<string, AnyOperation<chat_v1.Chat>>;
