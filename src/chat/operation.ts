import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { type Operation, operation } from '../lib/operation.js';

export const chatOperation = <In extends z.ZodObject, Out extends z.ZodObject>(
  def: Operation<chat_v1.Chat, In, Out>,
): Operation<chat_v1.Chat, In, Out> => operation(def);
