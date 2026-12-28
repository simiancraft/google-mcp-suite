import { expect, it } from 'bun:test';
import { soleTaskList } from './task-lookup.js';

it('names the one list that holds a task', () => {
  expect(soleTaskList('task-1', ['list-b'])).toBe('list-b');
});

it('refuses a task found nowhere', () => {
  expect(() => soleTaskList('task-1', [])).toThrow('No task has the ID task-1 in any task list.');
});

it('refuses a task found more than once, in different lists or the same one', () => {
  expect(() => soleTaskList('task-1', ['list-a', 'list-b'])).toThrow(
    'Task ID task-1 matched 2 records; refusing to guess which one is meant.',
  );
  expect(() => soleTaskList('task-1', ['list-a', 'list-a', 'list-a'])).toThrow(
    'Task ID task-1 matched 3 records',
  );
});
