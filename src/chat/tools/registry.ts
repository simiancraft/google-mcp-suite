import type { chat_v1 } from '@googleapis/chat';
import type { AnyOperation } from '../../lib/operation.js';
import { add_reaction } from './add_reaction/index.js';
import { list_messages } from './list_messages/index.js';
import { search_messages } from './search_messages/index.js';

export const tools = {
  list_messages,
  search_messages,
  add_reaction,
} satisfies Record<string, AnyOperation<chat_v1.Chat>>;
