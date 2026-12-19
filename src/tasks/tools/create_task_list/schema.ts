import { z } from 'zod';
import { TaskList } from '../../entities/TaskList.js';

export const schema = {
  input: z.strictObject({
    title: TaskList.shape.title
      .regex(/\S/)
      .describe('New task list title, up to 1024 UTF-16 code units.'),
  }),
  output: TaskList,
};
