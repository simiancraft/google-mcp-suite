import { expect, it } from 'bun:test';
import { Task } from '../entities/Task.js';
import { projectTask } from './task.js';

const updated = '2026-12-01T00:00:00.000Z';

it('projects every REST field the documented Task can carry', () => {
  const task = projectTask(
    {
      id: 'task-1',
      updated,
      title: 'Ship it',
      notes: 'See https://example.com',
      status: 'completed',
      completed: '2026-12-02T03:30:00.000Z',
      deleted: true,
      hidden: true,
      due: '2026-12-05T00:00:00.000Z',
      deadline: { date: { year: 2026, month: 12, day: 9 } },
      webViewLink: 'https://tasks.google.com/task/task-1',
      assignmentInfo: { surfaceType: 'DOCUMENT', linkToTask: 'https://docs.google.com/x' },
      parent: 'task-0',
      position: '00000000000000000010',
      etag: 'ignored',
      selfLink: 'ignored',
      links: [{ type: 'email', link: 'ignored' }],
    },
    'list-a',
  );
  expect(Task.parse(task)).toEqual({
    id: 'task-1',
    lastModified: updated,
    taskListId: 'list-a',
    title: 'Ship it',
    description: 'See https://example.com',
    completed: true,
    deleted: true,
    scheduledDate: '2026-12-05',
    deadlineDate: '2026-12-09',
    link: 'https://tasks.google.com/task/task-1',
    assignmentInfo: { surfaceType: 'DOCUMENT' },
    parentTaskId: 'task-0',
    position: '00000000000000000010',
  });
});

it('projects a bare open task without inventing fields', () => {
  expect(projectTask({ id: 'task-2', updated, status: 'needsAction' }, 'list-b')).toStrictEqual(
    Task.parse({
      id: 'task-2',
      lastModified: updated,
      taskListId: 'list-b',
      completed: false,
      deleted: false,
    }),
  );
});

it('keeps position an opaque string and drops surface types it cannot name', () => {
  const task = projectTask(
    {
      id: 'task-3',
      updated,
      position: '09',
      title: '',
      assignmentInfo: { surfaceType: 'GMAIL' },
      deadline: { date: { year: 2026, month: 0, day: 0 } },
    },
    'list-a',
  );
  expect(task.position).toBe('09');
  expect(task.title).toBe('');
  expect(task.assignmentInfo).toEqual({});
  expect(task.deadlineDate).toBeUndefined();
  expect(projectTask({ id: 'task-4', updated, deadline: {} }, 'list-a').deadlineDate).toBe(
    undefined,
  );
});

it('refuses a record Google returned without an ID or a modification time', () => {
  expect(() => projectTask({ updated }, 'list-a')).toThrow();
  expect(() => projectTask({ id: 'task-5' }, 'list-a')).toThrow();
});
