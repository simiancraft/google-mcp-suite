import { z } from 'zod';

/** A task list containing tasks. */
export const TaskList = z.strictObject({
  id: z
    .string()
    .min(1)
    .describe('Unique REST ID of the task list, including for the default list.'),
  title: z
    .string()
    .min(1)
    .max(1024)
    .refine((title) => title.length <= 1024, 'Title exceeds 1024 UTF-16 code units.')
    .describe('Title of the task list, up to 1024 UTF-16 code units.'),
  lastModified: z.iso.datetime().describe('Last modification time in UTC.'),
});
