import { z } from 'zod';

/** A day-granular window on one date property of a task. */
const TimeFilter = z.strictObject({
  property: z
    .enum(['SCHEDULED_TIME', 'COMPLETED_TIME'])
    .describe(
      'Date property the window applies to: SCHEDULED_TIME is the scheduled day (scheduledDate); COMPLETED_TIME is the day the task was completed. Tasks without that date never match.',
    ),
  startDate: z.iso
    .date()
    .optional()
    .describe('Inclusive first day in YYYY-MM-DD format. Omit to query everything up to endDate.'),
  endDate: z.iso
    .date()
    .optional()
    .describe(
      'Inclusive last day in YYYY-MM-DD format. Omit to query everything from startDate onward.',
    ),
  timeZone: z
    .string()
    .optional()
    .describe(
      'IANA time zone ID such as America/New_York (default UTC). Sets the day boundaries for COMPLETED_TIME; ignored for SCHEDULED_TIME.',
    ),
});

/** Structured criteria selecting tasks. Starred filtering is not available through REST. */
export const TaskFilter = z.strictObject({
  taskListId: z
    .string()
    .regex(/\S/)
    .optional()
    .describe(
      'REST ID from list_task_lists, or ~default for the default list. Omit to read every list.',
    ),
  state: z
    .enum(['UNCOMPLETED', 'COMPLETED', 'ALL'])
    .optional()
    .describe(
      'Completion state. Defaults to UNCOMPLETED, or to COMPLETED when timeFilter.property is COMPLETED_TIME, which cannot be combined with UNCOMPLETED.',
    ),
  timeFilter: TimeFilter.optional().describe('Restricts tasks to a window of days.'),
  includeDeleted: z
    .boolean()
    .optional()
    .describe('Whether deleted tasks are returned, with deleted set to true (default false).'),
});
