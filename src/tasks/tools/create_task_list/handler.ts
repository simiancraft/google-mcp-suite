import type { tasks_v1 } from '@googleapis/tasks';
import type { z } from 'zod';
import { projectTaskList } from '../../lib/task-list.js';
import type { schema } from './schema.js';

// https://developers.google.com/workspace/tasks/reference/rest/v1/tasklists/insert
export async function handler(
  client: tasks_v1.Tasks,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await client.tasklists.insert({ requestBody: { title: args.title } });
  return projectTaskList(data);
}
