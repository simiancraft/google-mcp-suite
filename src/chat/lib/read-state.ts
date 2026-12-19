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

/** A point in time as protobuf counts it: whole seconds since the epoch, then nanoseconds forward. */
type Instant = { seconds: number; nanos: number };

// Year 0000 is refused as written. The Timestamp range starts at year 0001, and
// Google documents no reading for 0000 digits that an offset carries into year 0001.
const RFC_3339 =
  /^((?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(?:Z|([+-])([01]\d|2[0-3]):([0-5]\d))$/;

/**
 * The whole seconds a Timestamp can hold, both ends included:
 * 0001-01-01T00:00:00Z through the last second of 9999-12-31.
 */
const EARLIEST_SECONDS = -62135596800;
const LATEST_SECONDS = 253402300799;

/**
 * Read an RFC 3339 timestamp without losing its offset or its nanoseconds; a
 * Date keeps only milliseconds. Returns undefined for anything else, including
 * a calendar date or clock time that does not exist, and an instant outside
 * the Timestamp range once its offset is applied.
 */
function instant(timestamp: string): Instant | undefined {
  const match = RFC_3339.exec(timestamp);
  if (!match) return undefined;
  const [, local = '', fraction = '', sign, hours, minutes] = match;
  const millis = Date.parse(`${local}Z`);
  // Date.parse rolls 02-30 and 24:00:00 over instead of refusing them.
  if (Number.isNaN(millis) || !new Date(millis).toISOString().startsWith(local)) return undefined;
  const offset = (Number(hours ?? 0) * 60 + Number(minutes ?? 0)) * 60;
  const seconds = millis / 1000 - (sign === '-' ? -offset : offset);
  // The digits alone can read in range while the offset carries the instant out of it.
  if (seconds < EARLIEST_SECONDS || seconds > LATEST_SECONDS) return undefined;
  return { seconds, nanos: Number(fraction.padEnd(9, '0')) };
}

/**
 * The instant mark_as_unread was asked for, refused unless it is an RFC 3339
 * timestamp inside the Timestamp range.
 */
export function requestedInstant(lastReadTime: string): Instant {
  const requested = instant(lastReadTime);
  if (!requested) {
    throw new Error(
      'lastReadTime must be an RFC 3339 timestamp from 0001-01-01T00:00:00Z through 9999-12-31T23:59:59.999999999Z.',
    );
  }
  return requested;
}

/**
 * True when the requested instant is before the current read boundary, the
 * one case mark_as_unread writes. Google documents no default for a read state
 * without a timestamp, so that case is refused rather than guessed.
 */
export function precedesReadState(
  requested: Instant,
  current: chat_v1.Schema$SpaceReadState | chat_v1.Schema$ThreadReadState,
): boolean {
  const boundary = instant(current.lastReadTime ?? '');
  if (!boundary) {
    throw new Error(
      'Google returned no usable lastReadTime for the current read state, so the request cannot be compared with it; nothing was changed.',
    );
  }
  return (requested.seconds - boundary.seconds || requested.nanos - boundary.nanos) < 0;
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
