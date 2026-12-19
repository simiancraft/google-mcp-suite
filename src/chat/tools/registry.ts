import type { chat_v1 } from '@googleapis/chat';
import type { AnyOperation } from '../../lib/operation.js';
import { add_reaction } from './add_reaction/index.js';
import { list_messages } from './list_messages/index.js';
import { search_messages } from './search_messages/index.js';
import { send_message } from './send_message/index.js';

export const tools = {
  list_messages,
  search_messages,
  send_message,
  add_reaction,
} satisfies Record<string, AnyOperation<chat_v1.Chat>>;
