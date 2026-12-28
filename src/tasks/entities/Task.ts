import { z } from 'zod';

/** A task (a to-do or reminder) in a task list. */
export const Task = z.strictObject({
  id: z
    .string()
    .min(1)
    .describe('Unique REST ID of the task. IDs from Google’s hosted Tasks MCP server do not work.'),
  lastModified: z.iso.datetime().describe('Last modification time in UTC.'),
  taskListId: z.string().min(1).describe('REST ID of the task list the task belongs to.'),
  title: z.string().optional().describe('Title of the task. May contain URLs. Empty if untitled.'),
  description: z.string().optional().describe('Notes of the task. May contain URLs.'),
  completed: z.boolean().describe('Whether the task is completed.'),
  deleted: z.boolean().describe('Whether the task is deleted.'),
  scheduledDate: z.iso
    .date()
    .optional()
    .describe('Scheduled date in YYYY-MM-DD format. REST exposes no scheduled time.'),
  deadlineDate: z.iso.date().optional().describe('Deadline date in YYYY-MM-DD format.'),
  link: z.string().optional().describe('Web link to the task in Google Tasks.'),
  assignmentInfo: z
    .strictObject({
      surfaceType: z
        .enum(['DOCUMENT', 'SPACE'])
        .optional()
        .describe(
          'Surface the shared task comes from: DOCUMENT is a Docs, Sheets, or Slides document; SPACE is a Chat space.',
        ),
    })
    .optional()
    .describe('Assignment context. Unset if the task is not shared.'),
  parentTaskId: z.string().optional().describe('ID of the parent task. Set only for subtasks.'),
  position: z
    .string()
    .optional()
    .describe(
      'Opaque position among sibling tasks. A greater string sorts later; it is not a number.',
    ),
});
