import type { tasks_v1 } from '@googleapis/tasks';
import type { AnyOperation } from '../../lib/operation.js';
import { create_task_list } from './create_task_list/index.js';
import { get_task } from './get_task/index.js';
import { list_task_lists } from './list_task_lists/index.js';
import { list_tasks } from './list_tasks/index.js';
import { update_task_list } from './update_task_list/index.js';

export const tools = {
  list_task_lists,
  create_task_list,
  update_task_list,
  list_tasks,
  get_task,
} satisfies Record<string, AnyOperation<tasks_v1.Tasks>>;
