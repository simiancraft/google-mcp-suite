import { z } from 'zod';
import { TaskList } from '../../entities/TaskList.js';

export const schema = {
  input: z.strictObject({
    pageSize: z
      .int()
      .positive()
      .optional()
      .describe('Maximum number of task lists to return (default 100).'),
  }),
  output: z.strictObject({
    taskLists: z.array(TaskList).describe('Task lists for this account.'),
    hasMoreItems: z.boolean().describe('Whether additional task lists are available.'),
  }),
};
