import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { type Operation, operation } from '../lib/operation.js';
import type { ChatAccount } from './lib/account.js';

/** The Chat API client, carrying the account it acts as, read on request. */
export type ChatClient = chat_v1.Chat & { account: () => Promise<ChatAccount> };

/**
 * `operation()` bound to the Chat client. A handler that needs the account
 * declares `ChatClient`; every other handler declares `chat_v1.Chat`.
 */
export const chatOperation = <
  Client extends chat_v1.Chat,
  In extends z.ZodObject,
  Out extends z.ZodObject,
>(
  def: Operation<Client, In, Out>,
): Operation<Client, In, Out> => operation(def);
