import { z } from 'zod';
import { Task } from '../../entities/Task.js';
import { TaskFilter } from '../../entities/TaskFilter.js';

export const schema = {
  input: z.strictObject({
    filter: TaskFilter.optional().describe('Structured filtering criteria.'),
    pageSize: z
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe(
        'Maximum number of tasks to return, from 1 to 100 (default 100). If more match, the response includes nextPageToken.',
      ),
    pageToken: z
      .string()
      .min(1)
      .optional()
      .describe(
        'The nextPageToken from a previous list_tasks call. All other request fields must match the call that returned it.',
      ),
  }),
  output: z.strictObject({
    tasks: z.array(Task).describe('Tasks returned.'),
    nextPageToken: z
      .string()
      .optional()
      .describe('Pass as pageToken to get the next page. Absent when there are no more tasks.'),
  }),
};
