#!/usr/bin/env python3
"""Hand-written mutation probe for mark_as_read and mark_as_unread.

Run from the root of a clean checkout after `bun install`. For each mutant: apply one
source edit, run `bun test src/chat`, record whether the suite caught it, then restore the
file with `git checkout`. A mutant is "killed" when the test command exits non-zero. The
tree is left clean. Nothing is committed and no network is used (the tests use stub clients).
"""
import subprocess
import sys

LIB = "src/chat/lib/read-state.ts"
READ = "src/chat/tools/mark_as_read/handler.ts"
UNREAD = "src/chat/tools/mark_as_unread/handler.ts"

MUTANTS = [
    ("write mask spelled lastReadTime instead of last_read_time", LIB,
     "export const READ_STATE_MASK = 'last_read_time';",
     "export const READ_STATE_MASK = 'lastReadTime';"),
    ("conversation marked read with the wall clock instead of the fixed latest instant", READ,
     "requestBody: { lastReadTime: LATEST_INSTANT },",
     "requestBody: { lastReadTime: new Date().toISOString() },"),
    ("thread with no newest message gets a guessed wall-clock write", READ,
     "const lastReadTime = data.messages?.[0]?.createTime;",
     "const lastReadTime = data.messages?.[0]?.createTime ?? new Date().toISOString();"),
    ("thread list asks oldest first", LIB,
     "orderBy: 'create_time DESC',",
     "orderBy: 'create_time ASC',"),
    ("thread list asks for two messages", LIB,
     "pageSize: 1,",
     "pageSize: 2,"),
    ("thread list drops the thread filter", LIB,
     "filter: `thread.name = ${thread}`,",
     "filter: '',"),
    ("read state addressed to another user than me", LIB,
     "return `users/me/${spaceName(conversationId)}/spaceReadState`;",
     "return `users/123/${spaceName(conversationId)}/spaceReadState`;"),
    ("thread read state addressed to another user than me", LIB,
     "return `users/me/${threadName(threadId)}/threadReadState`;",
     "return `users/123/${threadName(threadId)}/threadReadState`;"),
    ("unread writes on a tie (<= instead of <)", LIB,
     "requested.nanos - boundary.nanos) < 0;",
     "requested.nanos - boundary.nanos) <= 0;"),
    ("unread comparison ignores nanoseconds", LIB,
     "(requested.seconds - boundary.seconds || requested.nanos - boundary.nanos) < 0",
     "(requested.seconds - boundary.seconds) < 0"),
    ("unread comparison ignores the UTC offset", LIB,
     "const offset = (Number(hours ?? 0) * 60 + Number(minutes ?? 0)) * 60;",
     "const offset = 0;"),
    ("unread comparison applies a negative offset with the wrong sign", LIB,
     "(sign === '-' ? -offset : offset)",
     "offset"),
    ("missing current timestamp is assumed to be the epoch instead of refused", LIB,
     "const boundary = instant(current.lastReadTime ?? '');",
     "const boundary = instant(current.lastReadTime ?? '1970-01-01T00:00:00Z');"),
    ("stale credentials recorded per item instead of rethrown", LIB,
     "if (isInvalidGrant(error)) throw error;",
     ""),
    ("failures keyed by ID instead of zero-based index", LIB,
     "failed[index] = errorMessage(error);",
     "failed[id] = errorMessage(error);"),
    ("first item failure stops the rest", LIB,
     "failed[index] = errorMessage(error);",
     "failed[index] = errorMessage(error);\n      break;"),
    ("calendar dates that do not exist are accepted", LIB,
     "if (Number.isNaN(millis) || !new Date(millis).toISOString().startsWith(local)) return undefined;",
     "if (Number.isNaN(millis)) return undefined;"),
    ("mark_as_read accepts a call with no IDs", READ,
     "if (conversationIds.length + threadIds.length === 0) {",
     "if (false) {"),
    ("mark_as_read handles threads before conversations", READ,
     "failedConversationReadStates: await failedReadStates(conversationIds, async (id) => {",
     "failedThreadReadStates: {},\n    failedConversationReadStates: await failedReadStates(conversationIds.slice().reverse(), async (id) => {"),
    ("mark_as_read conversationIds cap raised to 11", "src/chat/tools/mark_as_read/schema.ts",
     "    conversationIds: z\n      .array(z.string())\n      .max(10)",
     "    conversationIds: z\n      .array(z.string())\n      .max(11)"),
    ("mark_as_read threadIds cap raised to 11", "src/chat/tools/mark_as_read/schema.ts",
     "    threadIds: z\n      .array(z.string())\n      .max(10)",
     "    threadIds: z\n      .array(z.string())\n      .max(11)"),
    ("mark_as_unread conversation always writes", UNREAD,
     "if (precedesReadState(requested, data)) {\n      await chat.users.spaces.updateSpaceReadState({",
     "if (precedesReadState(requested, data) || true) {\n      await chat.users.spaces.updateSpaceReadState({"),
    ("mark_as_unread thread always writes", UNREAD,
     "if (precedesReadState(requested, data)) {\n    await chat.users.spaces.threads.updateThreadReadState({",
     "if (precedesReadState(requested, data) || true) {\n    await chat.users.spaces.threads.updateThreadReadState({"),
    ("mark_as_unread thread accepts a pre-1970 time", UNREAD,
     "if (requested.seconds < 0) {",
     "if (false) {"),
    ("mark_as_unread accepts both targets", UNREAD,
     "if (threadId !== undefined) throw new Error(EXACTLY_ONE);",
     ""),
    ("mark_as_unread writes without the update mask", UNREAD,
     "updateMask: READ_STATE_MASK,\n        requestBody: { lastReadTime },",
     "requestBody: { lastReadTime },"),
    ("mark_as_unread writes an extra field beside lastReadTime", UNREAD,
     "requestBody: { lastReadTime },\n      });\n    }\n    return {};\n  }\n  if (threadId === undefined)",
     "requestBody: { lastReadTime, name },\n      });\n    }\n    return {};\n  }\n  if (threadId === undefined)"),
    ("mark_as_read destructive hint flipped to false", "src/chat/tools/mark_as_read/index.ts",
     "destructiveHint: true,", "destructiveHint: false,"),
    ("mark_as_unread idempotent hint flipped to false", "src/chat/tools/mark_as_unread/index.ts",
     "idempotentHint: true,", "idempotentHint: false,"),
    ("mark_as_unread cites the mark_as_read page", "src/chat/tools/mark_as_unread/index.ts",
     "tools_list/mark_as_unread'", "tools_list/mark_as_read'"),
    ("mark_as_unread dropped from the registry", "src/chat/tools/registry.ts",
     "  mark_as_read,\n  mark_as_unread,\n}", "  mark_as_read,\n}"),
    # The Timestamp range, 0001-01-01T00:00:00Z through the last second of 9999-12-31.
    ("range: the earliest bound is not checked", LIB,
     "if (seconds < EARLIEST_SECONDS || seconds > LATEST_SECONDS) return undefined;",
     "if (seconds > LATEST_SECONDS) return undefined;"),
    ("range: the latest bound is not checked", LIB,
     "if (seconds < EARLIEST_SECONDS || seconds > LATEST_SECONDS) return undefined;",
     "if (seconds < EARLIEST_SECONDS) return undefined;"),
    ("range: no bound is checked at all", LIB,
     "if (seconds < EARLIEST_SECONDS || seconds > LATEST_SECONDS) return undefined;",
     ""),
    ("range: checked on the written digits, before the offset is applied", LIB,
     "if (seconds < EARLIEST_SECONDS || seconds > LATEST_SECONDS) return undefined;",
     "if (millis / 1000 < EARLIEST_SECONDS || millis / 1000 > LATEST_SECONDS) return undefined;"),
    ("range: the earliest instant itself is refused (<= instead of <)", LIB,
     "if (seconds < EARLIEST_SECONDS ||",
     "if (seconds <= EARLIEST_SECONDS ||"),
    ("range: the latest second itself is refused (>= instead of >)", LIB,
     "|| seconds > LATEST_SECONDS) return undefined;",
     "|| seconds >= LATEST_SECONDS) return undefined;"),
    ("range: the earliest bound is one second too early", LIB,
     "const EARLIEST_SECONDS = -62135596800;",
     "const EARLIEST_SECONDS = -62135596801;"),
    ("range: the earliest bound is one second too late", LIB,
     "const EARLIEST_SECONDS = -62135596800;",
     "const EARLIEST_SECONDS = -62135596799;"),
    ("range: the latest bound is one second too late", LIB,
     "const LATEST_SECONDS = 253402300799;",
     "const LATEST_SECONDS = 253402300800;"),
    ("range: the latest bound is one second too early", LIB,
     "const LATEST_SECONDS = 253402300799;",
     "const LATEST_SECONDS = 253402300798;"),
    ("range: a written year 0000 is accepted when its offset carries it into year 0001", LIB,
     "/^((?!0000)\\d{4}-",
     "/^((?:)\\d{4}-"),
    ("range: an unusable current state is treated as the latest instant instead of refused", LIB,
     "const boundary = instant(current.lastReadTime ?? '');\n  if (!boundary) {",
     "const boundary = instant(current.lastReadTime ?? '') ?? { seconds: 253402300799, nanos: 999999999 };\n  if (!boundary) {"),
]


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)


def main():
    head = run(["git", "rev-parse", "HEAD"]).stdout.strip()
    print(f"head: {head}")
    print(f"bun: {run(['bun', '--version']).stdout.strip()}")
    dirty = run(["git", "status", "--porcelain", "--untracked-files=no"]).stdout.strip()
    if dirty:
        print("refusing to run: tracked changes present")
        return 2
    base = run(["bun", "test", "src/chat"])
    tail = [line for line in base.stderr.splitlines() if line.strip().endswith((" pass", " fail"))]
    print(f"baseline `bun test src/chat`: exit {base.returncode}; {'; '.join(s.strip() for s in tail)}")
    if base.returncode != 0:
        return 2
    print()
    survived = 0
    for number, (name, path, old, new) in enumerate(MUTANTS, 1):
        with open(path, encoding="utf-8") as handle:
            source = handle.read()
        if source.count(old) != 1:
            print(f"M{number:02d} NOT APPLIED ({source.count(old)} matches): {name}")
            survived += 1
            continue
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(source.replace(old, new))
        result = run(["bun", "test", "src/chat"])
        run(["git", "checkout", "--", path])
        fails = [line.strip() for line in result.stderr.splitlines() if line.strip().endswith(" fail")]
        failing = sorted({line.strip()[7:].split(" [")[0] for line in result.stderr.splitlines()
                          if line.strip().startswith("(fail)")})
        verdict = "killed" if result.returncode != 0 else "SURVIVED"
        if result.returncode == 0:
            survived += 1
        print(f"M{number:02d} {verdict:8s} exit {result.returncode}  {'; '.join(fails) or 'no fail count'}  [{path}] {name}")
        for test in failing[:4]:
            print(f"      caught by: {test}")
        if len(failing) > 4:
            print(f"      and {len(failing) - 4} more")
    after = run(["git", "status", "--porcelain", "--untracked-files=no"]).stdout.strip()
    print()
    print(f"mutants: {len(MUTANTS)}; killed: {len(MUTANTS) - survived}; survived or not applied: {survived}")
    print(f"tree clean after: {'yes' if not after else 'NO'}")
    return 0 if survived == 0 and not after else 1


sys.exit(main())
