import type { tasks_v1 } from '@googleapis/tasks';
import type { z } from 'zod';
import { type Operation, operation } from '../lib/operation.js';

export const tasksOperation = <In extends z.ZodObject, Out extends z.ZodObject>(
  def: Operation<tasks_v1.Tasks, In, Out>,
): Operation<tasks_v1.Tasks, In, Out> => operation(def);
