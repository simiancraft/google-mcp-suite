import { expect, it } from 'bun:test';
import {
  decodeContinuation,
  encodeContinuation,
  nextPosition,
  startPosition,
  takeRows,
  traversalOrder,
} from './task-paging.js';
import { taskQuery } from './task-query.js';

const query = taskQuery({ taskListId: 'list-a' }, 2);
const position = { list: 'list-a', page: 'rest-token', skip: 1, after: 'a1' };

it('round-trips a position through an opaque token', () => {
  const token = encodeContinuation(query, position);
  expect(token).toMatch(/^[\w-]+$/);
  expect(token).not.toContain('list-a');
  expect(decodeContinuation(token, query)).toEqual(position);
  expect(decodeContinuation(encodeContinuation(query, { list: 'list-a', skip: 0 }), query)).toEqual(
    { list: 'list-a', skip: 0 },
  );
});

it('accepts a token under an equivalent request and refuses any other', () => {
  const token = encodeContinuation(query, position);
  const same = taskQuery({ taskListId: 'list-a', state: 'UNCOMPLETED', includeDeleted: false }, 2);
  expect(decodeContinuation(token, same)).toEqual(position);
  const changed = [
    taskQuery({ taskListId: 'list-a' }, 3),
    taskQuery({ taskListId: 'list-b' }, 2),
    taskQuery({}, 2),
    taskQuery({ taskListId: 'list-a', state: 'ALL' }, 2),
    taskQuery({ taskListId: 'list-a', includeDeleted: true }, 2),
    taskQuery({ taskListId: 'list-a', timeFilter: { property: 'SCHEDULED_TIME' } }, 2),
  ];
  for (const other of changed) {
    expect(() => decodeContinuation(token, other)).toThrow(
      'pageToken was issued for a different filter or pageSize.',
    );
  }
});

it('refuses tokens it did not issue', () => {
  const forged = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const tokens = [
    'not base64 json',
    'rest-token',
    forged(null),
    forged({ position }),
    forged({ query: 'x', position: { ...position, skip: -1 } }),
    forged({ query: 'x', position: { ...position, extra: true } }),
    forged({ query: 'x', position: { skip: 0 } }),
  ];
  for (const token of tokens) {
    expect(() => decodeContinuation(token, query)).toThrow(
      'pageToken is not a nextPageToken from list_tasks.',
    );
  }
});

it('orders lists by ID, once each, and refuses a list without one', () => {
  expect(traversalOrder(['list-b', 'list-a', 'list-b', 'list-C'])).toEqual([
    'list-C',
    'list-a',
    'list-b',
  ]);
  expect(traversalOrder([])).toEqual([]);
  for (const missing of [null, undefined, '']) {
    expect(() => traversalOrder(['list-a', missing])).toThrow(
      'Google returned a task list without an ID.',
    );
  }
});

it('starts at the first list, or where a continuation of this account stopped', () => {
  expect(startPosition([])).toBeUndefined();
  expect(startPosition(['list-a', 'list-b'])).toEqual({ list: 'list-a', skip: 0 });
  expect(startPosition(['list-a', 'list-b'], position)).toBe(position);
  expect(() => startPosition(['list-x'], position)).toThrow(
    'pageToken points at a task list this account does not have.',
  );
});

it('takes rows without skipping or repeating across a resumed REST page', () => {
  const rows = ['a1', 'a2', 'a3'].map((id) => ({ id }));
  const fresh = { list: 'list-a', skip: 0 };
  expect(takeRows(rows, fresh, 2)).toEqual({
    rows: [{ id: 'a1' }, { id: 'a2' }],
    exhausted: false,
    resume: { list: 'list-a', skip: 2, after: 'a2' },
  });
  expect(takeRows(rows, { list: 'list-a', skip: 2, after: 'a2' }, 2)).toEqual({
    rows: [{ id: 'a3' }],
    exhausted: true,
    resume: { list: 'list-a', skip: 3, after: 'a3' },
  });
  expect(takeRows(rows, fresh, 3).exhausted).toBe(true);
  expect(takeRows([], fresh, 3)).toEqual({ rows: [], exhausted: true, resume: fresh });
  expect(takeRows(rows, { ...position, skip: 3, after: 'a3' }, 1)).toEqual({
    rows: [],
    exhausted: true,
    resume: { ...position, skip: 3, after: 'a3' },
  });
});

it('refuses to resume when the rows before the resume point changed', () => {
  const stale = { list: 'list-a', skip: 2, after: 'a2' };
  for (const ids of [['a1', 'a3'], ['a2', 'a1', 'a3'], ['a1'], []]) {
    expect(() =>
      takeRows(
        ids.map((id) => ({ id })),
        stale,
        2,
      ),
    ).toThrow('Tasks changed since pageToken was issued.');
  }
});

it('advances to the next REST page, then the next list, then stops', () => {
  const lists = ['list-a', 'list-b'];
  expect(nextPosition(lists, position, 'next-token')).toEqual({
    list: 'list-a',
    page: 'next-token',
    skip: 0,
  });
  for (const none of [undefined, null, '']) {
    expect(nextPosition(lists, position, none)).toEqual({ list: 'list-b', skip: 0 });
  }
  expect(nextPosition(lists, { list: 'list-b', skip: 0 }, undefined)).toBeUndefined();
});
