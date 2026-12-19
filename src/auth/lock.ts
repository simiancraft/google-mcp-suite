/**
 * One consent flow at a time per config directory. Two flows at once put two
 * account choosers in front of the person, and a mis-pick binds the wrong
 * mailbox to a label, so a second flow fails fast instead of opening another.
 *
 * The lock is a file created exclusively in the tokens directory. It records
 * the holder's pid, host name, start time, and timeout, so a lock a crashed
 * flow left behind is replaced rather than blocking every later flow. A pid
 * means something only on the host that wrote it: two containers sharing the
 * config volume each have their own pid namespace (and host name), so a
 * holder recorded under another host name is judged by age alone.
 */
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

const LOCK_FILE = '.auth.lock';

/** Slack past the holder's own timeout before its lock counts as abandoned. */
const GRACE_MS = 60 * 1000;

const Holder = z.object({
  pid: z.number(),
  // Absent in locks written before the host name was recorded: those are this host's.
  host: z.string().optional(),
  startedAt: z.number(),
  timeoutMs: z.number(),
});
type Holder = z.infer<typeof Holder>;

type Seen = { raw: string; mtimeMs: number };

/** The lock's bytes and age; a lock released mid-inspection reads as empty and ancient. */
function inspect(file: string): Seen {
  try {
    return { raw: readFileSync(file, 'utf8'), mtimeMs: statSync(file).mtimeMs };
  } catch {
    return { raw: '', mtimeMs: 0 };
  }
}

/** The recorded holder, or undefined for a torn or foreign file. */
function holderOf(raw: string): Holder | undefined {
  try {
    return Holder.parse(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

/** True when `pid` is a live process; EPERM means it exists under another user. */
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Stale when the holder is older than its own timeout plus a grace (which also
 * covers a reused pid), or, on this host, when its pid is gone. A holder from
 * another host (another container's pid namespace) is judged by age alone. A
 * torn lock, whose holder died between creating and writing it, is judged by
 * its file age alone.
 */
function isStale({ raw, mtimeMs }: Seen, timeoutMs: number): boolean {
  const holder = holderOf(raw);
  if (!holder) return Date.now() - mtimeMs > timeoutMs + GRACE_MS;
  if (Date.now() - holder.startedAt > holder.timeoutMs + GRACE_MS) return true;
  const local = holder.host === undefined || holder.host === os.hostname();
  return local && !isRunning(holder.pid);
}

function create(file: string, body: string): boolean {
  try {
    writeFileSync(file, body, { flag: 'wx', mode: 0o600 });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    return false;
  }
}

function busy(raw: string): string {
  const holder = holderOf(raw);
  const where = holder?.host === undefined ? '' : ` on ${holder.host}`;
  const who = holder
    ? ` (pid ${holder.pid}${where}, since ${new Date(holder.startedAt).toISOString()})`
    : '';
  return `Another authorization is in progress${who}; run one auth command at a time, and rerun once it finishes.`;
}

/**
 * Take the consent lock in `dir` for a flow that gives up after `timeoutMs`,
 * and return its release. Throws when a running flow holds it; replaces a
 * stale one. Release removes the lock only while it is still this flow's.
 */
export function acquireAuthLock(dir: string, timeoutMs: number): () => void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, LOCK_FILE);
  const body = JSON.stringify({
    pid: process.pid,
    host: os.hostname(),
    startedAt: Date.now(),
    timeoutMs,
  });
  for (let attempt = 0; !create(file, body); attempt++) {
    const seen = inspect(file);
    if (attempt > 0 || !isStale(seen, timeoutMs)) throw new Error(busy(seen.raw));
    // Remove only the stale lock just read; a concurrent flow may have replaced it.
    if (inspect(file).raw === seen.raw) rmSync(file, { force: true });
  }
  return () => {
    if (inspect(file).raw === body) rmSync(file, { force: true });
  };
}
