import type { tasks_v1 } from '@googleapis/tasks';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectTaskList } from '../../lib/task-list.js';
import type { schema } from './schema.js';

export async function handler(
  client: tasks_v1.Tasks,
  { pageSize = 100 }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const taskLists: z.infer<typeof schema.output>['taskLists'] = [];
  let pageToken: string | undefined;
  // https://developers.google.com/workspace/tasks/reference/rest/v1/tasklists/list
  do {
    const remaining = pageSize - taskLists.length;
    const { data }: { data: tasks_v1.Schema$TaskLists } = await client.tasklists.list(
      forGoogle({ maxResults: Math.min(remaining, 1000), pageToken }),
    );
    const items = data.items ?? [];
    taskLists.push(...items.slice(0, remaining).map(projectTaskList));
    if (items.length > remaining) return { taskLists, hasMoreItems: true };
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken && taskLists.length < pageSize);
  return { taskLists, hasMoreItems: Boolean(pageToken) };
}
