import type { tasks_v1 } from '@googleapis/tasks';
import { TaskList } from '../entities/TaskList.js';

export function projectTaskList(list: tasks_v1.Schema$TaskList) {
  return TaskList.parse({ id: list.id, title: list.title, lastModified: list.updated });
}
