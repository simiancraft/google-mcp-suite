/** The one list holding a task, from every list a full scan found its ID in. */
export function soleTaskList(taskId: string, holders: string[]): string {
  const [taskListId, ...others] = holders;
  if (taskListId === undefined) throw new Error(`No task has the ID ${taskId} in any task list.`);
  if (others.length > 0) {
    throw new Error(
      `Task ID ${taskId} matched ${holders.length} records; refusing to guess which one is meant.`,
    );
  }
  return taskListId;
}
