import { z } from 'zod';
import { Task } from '../../entities/Task.js';

export const schema = {
  input: z.strictObject({
    taskId: z
      .string()
      .regex(/\S/)
      .describe('The REST ID of the task to return. Use list_tasks to find it.'),
  }),
  output: Task,
};
