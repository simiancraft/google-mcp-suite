import type { tasks_v1 } from '@googleapis/tasks';
import type { AnyOperation } from '../../lib/operation.js';
import { list_task_lists } from './list_task_lists/index.js';

export const tools = { list_task_lists } satisfies Record<string, AnyOperation<tasks_v1.Tasks>>;
