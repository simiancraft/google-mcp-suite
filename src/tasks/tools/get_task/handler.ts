import type { tasks_v1 } from '@googleapis/tasks';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectTask } from '../../lib/task.js';
import { soleTaskList } from '../../lib/task-lookup.js';
import { taskPageParams, taskQuery } from '../../lib/task-query.js';
import { taskListIds } from '../list_tasks/handler.js';
import type { schema } from './schema.js';

/**
 * Find the one task list holding a task ID. REST addresses a task by list and
 * ID, so every page of every list is read, with completed, hidden, assigned,
 * and deleted records included, and nothing is cached: a task that moved is
 * found where it is now. A failed page fails the lookup, and an ID found
 * nowhere or more than once refuses.
 */
export async function resolveTaskList(client: tasks_v1.Tasks, taskId: string): Promise<string> {
  const everyTask = taskPageParams(taskQuery({ state: 'ALL', includeDeleted: true }));
  const holders: string[] = [];
  for (const tasklist of await taskListIds(client, null)) {
    let pageToken: string | undefined;
    // https://developers.google.com/workspace/tasks/reference/rest/v1/tasks/list
    do {
      const { data }: { data: tasks_v1.Schema$Tasks } = await client.tasks.list(
        forGoogle({ ...everyTask, tasklist, pageToken }),
      );
      for (const task of data.items ?? []) if (task.id === taskId) holders.push(tasklist);
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);
  }
  return soleTaskList(taskId, holders);
}

export async function handler(
  client: tasks_v1.Tasks,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const tasklist = await resolveTaskList(client, args.taskId);
  // https://developers.google.com/workspace/tasks/reference/rest/v1/tasks/get
  const { data } = await client.tasks.get({ tasklist, task: args.taskId });
  return projectTask(data, tasklist);
}
