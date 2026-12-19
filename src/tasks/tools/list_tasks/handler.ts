import type { tasks_v1 } from '@googleapis/tasks';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectTask } from '../../lib/task.js';
import {
  decodeContinuation,
  encodeContinuation,
  nextPosition,
  startPosition,
  takeRows,
  traversalOrder,
} from '../../lib/task-paging.js';
import { matchesTaskQuery, taskPageParams, taskQuery } from '../../lib/task-query.js';
import type { schema } from './schema.js';

/**
 * The actual REST IDs of the lists a read covers, in traversal order: one
 * named list, the default list resolved to its real ID, or every list.
 */
export async function taskListIds(
  client: tasks_v1.Tasks,
  taskListId: string | null,
): Promise<string[]> {
  if (taskListId === '~default' || taskListId === '@default') {
    // https://developers.google.com/workspace/tasks/reference/rest/v1/tasklists/get
    const { data } = await client.tasklists.get({ tasklist: '@default' });
    return traversalOrder([data.id]);
  }
  if (taskListId !== null) return [taskListId];
  const ids: tasks_v1.Schema$TaskList['id'][] = [];
  let pageToken: string | undefined;
  // https://developers.google.com/workspace/tasks/reference/rest/v1/tasklists/list
  do {
    const { data }: { data: tasks_v1.Schema$TaskLists } = await client.tasklists.list(
      forGoogle({ maxResults: 1000, pageToken }),
    );
    ids.push(...(data.items ?? []).map((list) => list.id));
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken);
  return traversalOrder(ids);
}

export async function handler(
  client: tasks_v1.Tasks,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const query = taskQuery(args.filter, args.pageSize);
  const resumed =
    args.pageToken === undefined ? undefined : decodeContinuation(args.pageToken, query);
  const lists = await taskListIds(client, query.taskListId);
  const params = taskPageParams(query);
  const tasks: z.infer<typeof schema.output>['tasks'] = [];
  let position = startPosition(lists, resumed);
  while (position) {
    if (tasks.length === query.pageSize) {
      return { tasks, nextPageToken: encodeContinuation(query, position) };
    }
    const { list } = position;
    // https://developers.google.com/workspace/tasks/reference/rest/v1/tasks/list
    const { data }: { data: tasks_v1.Schema$Tasks } = await client.tasks.list(
      forGoogle({ ...params, tasklist: list, pageToken: position.page }),
    );
    const matched = (data.items ?? [])
      .filter((task) => matchesTaskQuery(query, task))
      .map((task) => projectTask(task, list));
    const taken = takeRows(matched, position, query.pageSize - tasks.length);
    tasks.push(...taken.rows);
    position = taken.exhausted ? nextPosition(lists, position, data.nextPageToken) : taken.resume;
  }
  return { tasks };
}
