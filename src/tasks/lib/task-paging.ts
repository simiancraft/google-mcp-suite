import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { TaskQuery } from './task-query.js';

/**
 * Where a traversal stands: a task list, the REST page of it to fetch (absent
 * for the first), and how many matching rows of that page were already
 * returned, ending with the row `after`.
 */
const Position = z.strictObject({
  list: z.string().min(1),
  page: z.string().min(1).optional(),
  skip: z.int().nonnegative(),
  after: z.string().min(1).optional(),
});
export type TaskPosition = z.infer<typeof Position>;

const Continuation = z.strictObject({ query: z.string(), position: Position });

const fingerprint = (query: TaskQuery) =>
  createHash('sha256').update(JSON.stringify(query)).digest('base64url');

/** An opaque pageToken: a position bound to the query it was reached under. */
export function encodeContinuation(query: TaskQuery, position: TaskPosition): string {
  return Buffer.from(JSON.stringify({ query: fingerprint(query), position })).toString('base64url');
}

/** Read a pageToken back, refusing one this server did not issue for this query. */
export function decodeContinuation(pageToken: string, query: TaskQuery): TaskPosition {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(pageToken, 'base64url').toString());
  } catch {
    decoded = undefined;
  }
  const continuation = Continuation.safeParse(decoded);
  if (!continuation.success) throw new Error('pageToken is not a nextPageToken from list_tasks.');
  if (continuation.data.query !== fingerprint(query)) {
    throw new Error(
      'pageToken was issued for a different filter or pageSize. Repeat the original request, or omit pageToken to start over.',
    );
  }
  return continuation.data.position;
}

/**
 * The stable order lists are traversed in: by ID, once each. Sorting makes the
 * order independent of how REST happens to return lists; a list without an ID
 * is an incomplete read and refuses.
 */
export function traversalOrder(ids: (string | null | undefined)[]): string[] {
  const known = ids.filter((id): id is string => Boolean(id));
  if (known.length !== ids.length) throw new Error('Google returned a task list without an ID.');
  return [...new Set(known)].sort();
}

/**
 * Where to begin: the first list, or a continuation's position. A position on
 * a list outside this traversal belongs to another account or another filter,
 * or its list is gone; a list ID is unique to its account, so this is what
 * keeps a continuation from crossing accounts.
 */
export function startPosition(lists: string[], resumed?: TaskPosition): TaskPosition | undefined {
  if (!resumed) return lists[0] === undefined ? undefined : { list: lists[0], skip: 0 };
  if (!lists.includes(resumed.list)) {
    throw new Error(
      'pageToken points at a task list this account does not have. Omit pageToken to start over.',
    );
  }
  return resumed;
}

/**
 * Take up to `room` rows from one REST page's matching rows, after the rows a
 * continuation already returned. The page is re-read on resume, so the row
 * before the resume point must still be the one the continuation recorded;
 * otherwise rows would repeat or go missing, and the read refuses.
 */
export function takeRows<Row extends { id: string }>(
  matched: Row[],
  position: TaskPosition,
  room: number,
): { rows: Row[]; exhausted: boolean; resume: TaskPosition } {
  if (position.skip > 0 && matched[position.skip - 1]?.id !== position.after) {
    throw new Error('Tasks changed since pageToken was issued. Omit pageToken to start over.');
  }
  const rest = matched.slice(position.skip);
  const rows = rest.slice(0, room);
  const after = rows.at(-1)?.id ?? position.after;
  return {
    rows,
    exhausted: rest.length <= room,
    resume: { ...position, skip: position.skip + rows.length, ...(after ? { after } : {}) },
  };
}

/** The position after a fully consumed REST page: its next page, else the next list. */
export function nextPosition(
  lists: string[],
  position: TaskPosition,
  nextPageToken: string | null | undefined,
): TaskPosition | undefined {
  if (nextPageToken) return { list: position.list, page: nextPageToken, skip: 0 };
  const next = lists[lists.indexOf(position.list) + 1];
  return next === undefined ? undefined : { list: next, skip: 0 };
}
