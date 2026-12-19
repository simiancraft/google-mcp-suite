import type { chat_v1 } from '@googleapis/chat';
import { isInvalidGrant } from '../../auth/oauth.js';
import { errorMessage } from '../../lib/utils/error.js';
import { spaceName } from './membership.js';

/** The only field either read state lets a caller write. */
export const READ_STATE_MASK = 'last_read_time';

/**
 * The last instant a Timestamp can hold. Google coerces a space lastReadTime
 * later than the newest top-level message down to that message's create time,
 * so this marks a conversation read without a clock: a wall-clock value from a
 * machine running behind would move the boundary backward instead.
 */
export const LATEST_INSTANT = '9999-12-31T23:59:59Z';

/** The account's read state for a conversation; users/me is the only user addressed. */
export function spaceReadStateName(conversationId: string): string {
  return `users/me/${spaceName(conversationId)}/spaceReadState`;
}

/** The thread's resource name, refused unless it is exactly spaces/{space}/threads/{thread}. */
function threadName(threadId: string): string {
  if (!/^spaces\/[\w-]+\/threads\/[\w-]+$/.test(threadId)) {
    throw new Error('threadId must be a thread resource name, spaces/{space}/threads/{thread}.');
  }
  return threadId;
}

/** The account's read state for a thread; users/me is the only user addressed. */
export function threadReadStateName(threadId: string): string {
  return `users/me/${threadName(threadId)}/threadReadState`;
}

/** The spaces.messages.list request for the newest message of one thread. */
export function newestThreadMessage(
  threadId: string,
): chat_v1.Params$Resource$Spaces$Messages$List {
  const thread = threadName(threadId);
  return {
    parent: thread.slice(0, thread.indexOf('/threads/')),
    filter: `thread.name = ${thread}`,
    orderBy: 'create_time DESC',
    pageSize: 1,
  };
}

/**
 * Run `mark` over each ID in order and collect the failures, keyed by the
 * ID's zero-based position in the request list. One item failing does not
 * stop the rest. Stale credentials are not an item failure: they propagate so
 * the server can reload the account and replay the whole call.
 */
export async function failedReadStates(
  ids: string[],
  mark: (id: string) => Promise<void>,
): Promise<Record<string, string>> {
  const failed: Record<string, string> = {};
  for (const [index, id] of ids.entries()) {
    try {
      await mark(id);
    } catch (error) {
      if (isInvalidGrant(error)) throw error;
      failed[index] = errorMessage(error);
    }
  }
  return failed;
}
