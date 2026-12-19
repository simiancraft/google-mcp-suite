import type { tasks_v1 } from '@googleapis/tasks';
import { forGoogle } from '../../lib/optionality.js';
import { narrow } from '../../lib/utils/narrow.js';
import { Task } from '../entities/Task.js';

/**
 * The REST Task with its `deadline`, which the reference documents and the
 * typed client (@googleapis/tasks 19.0.0) does not yet declare.
 * https://developers.google.com/workspace/tasks/reference/rest/v1/tasks
 */
type RestTask = tasks_v1.Schema$Task & {
  deadline?: {
    date?: { year?: number | null; month?: number | null; day?: number | null } | null;
  } | null;
};

const SURFACE_TYPES = Task.shape.assignmentInfo.unwrap().shape.surfaceType.unwrap().options;

/** A complete calendar date as YYYY-MM-DD; a date missing any part goes absent. */
function deadlineDate(date: NonNullable<RestTask['deadline']>['date']): string | undefined {
  if (!date?.year || !date.month || !date.day) return undefined;
  const pad = (part: number, width: number) => String(part).padStart(width, '0');
  return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`;
}

/**
 * Project a REST task into the documented Task. REST names no list on a task,
 * so the caller supplies the actual ID of the list it was read from. Stars,
 * attachments, scheduled times, time zones, and recurrence do not exist in
 * REST and stay absent; `position` stays REST's opaque string. Absent fields
 * are dropped, not carried as undefined keys, so the result is exactly the
 * Task that crosses the wire.
 */
export function projectTask(task: RestTask, taskListId: string) {
  const { assignmentInfo } = task;
  return Task.parse(
    forGoogle({
      id: task.id,
      lastModified: task.updated,
      taskListId,
      title: task.title ?? undefined,
      description: task.notes ?? undefined,
      completed: task.status === 'completed',
      deleted: task.deleted === true,
      scheduledDate: task.due?.slice(0, 10),
      deadlineDate: deadlineDate(task.deadline?.date),
      link: task.webViewLink ?? undefined,
      assignmentInfo: assignmentInfo
        ? forGoogle({ surfaceType: narrow(assignmentInfo.surfaceType, SURFACE_TYPES) })
        : undefined,
      parentTaskId: task.parent ?? undefined,
      position: task.position ?? undefined,
    }),
  );
}
