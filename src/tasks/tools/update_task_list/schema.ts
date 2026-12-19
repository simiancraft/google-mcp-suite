import { z } from 'zod';
import { TaskList } from '../../entities/TaskList.js';

export const schema = {
  input: z.strictObject({
    taskListId: z
      .string()
      .regex(/\S/)
      .describe('REST ID from list_task_lists or ~default for the default list.'),
    title: TaskList.shape.title
      .regex(/\S/)
      .describe('New task list title, up to 1024 UTF-16 code units.'),
  }),
  output: TaskList,
};
