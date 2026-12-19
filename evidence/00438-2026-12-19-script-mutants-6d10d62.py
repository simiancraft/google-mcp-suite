#!/usr/bin/env python3
"""Mutation check for search_conversations.

Applies one small behavioral mutation at a time to the source at the commit under
proof, runs the Chat test folder, and records whether the tests notice. The
source file is restored after every mutant. A mutant the tests fail on is
"killed"; one they pass on "survived" (a behavior no test pins).

Usage: mutants.py <checkout-dir>   (a throwaway checkout; files are rewritten in place)
"""
import subprocess
import sys

root = sys.argv[1]
H = "src/chat/tools/search_conversations/handler.ts"
C = "src/chat/lib/conversation.ts"

MUTANTS = [
    (H, "named and group listings swapped",
     "groupChats ? 'GROUP_CHAT' : 'SPACE'", "groupChats ? 'SPACE' : 'GROUP_CHAT'"),
    (H, "page size cap of 1000 removed",
     "Math.min(pageSize || 20, 1000)", "(pageSize || 20)"),
    (H, "page size zero no longer defaults to 20",
     "Math.min(pageSize || 20, 1000)", "Math.min(pageSize ?? 20, 1000)"),
    (H, "default page size 20 changed to 100",
     "Math.min(pageSize || 20, 1000)", "Math.min(pageSize || 100, 1000)"),
    (H, "HTTP 404 on the direct message lookup propagates as an error",
     "if (isNotFound(error)) return undefined;", ""),
    (H, "every direct message lookup error is swallowed as a miss",
     "if (isNotFound(error)) return undefined;", "if (error) return undefined;"),
    (H, "continuation token dropped when the filter empties the page",
     "nextPageToken: data.nextPageToken || undefined",
     "nextPageToken: conversations.length > 0 ? data.nextPageToken || undefined : undefined"),
    (H, "membership paging never stops early",
     "while (missing.size > 0 && pageToken)", "while (pageToken)"),
    (H, "only the first membership page is read",
     "while (missing.size > 0 && pageToken)", "while (false)"),
    (H, "membership page size changed",
     "parent, pageSize: 1000, pageToken", "parent, pageSize: 100, pageToken"),
    (H, "membership HUMAN filter removed",
     ", filter: 'member.type = \"HUMAN\"' }", " }"),
    (H, "invited members requested (showInvited)",
     ", filter: 'member.type = \"HUMAN\"' }", ", filter: 'member.type = \"HUMAN\"', showInvited: true }"),
    (H, "administrator access requested on the listing",
     "      pageToken,\n    }),", "      pageToken,\n      useAdminAccess: true,\n    }),"),
    (H, "any one requested participant is enough for a group chat",
     "return missing.size === 0;", "return missing.size < peers.length;"),
    (H, "name query ignored when listing",
     "if (!matchesSpaceName(space.displayName, spaceNameQuery)) continue;", ""),
    (H, "name query ignored for a direct message",
     "space !== undefined && matchesSpaceName(space.displayName, spaceNameQuery)", "space !== undefined"),
    (H, "group chat membership check skipped",
     "if (groupChats && !(space.name && (await holdsEveryPeer(chat, space.name, search.peers)))) {",
     "if (false) {"),
    (H, "name filter moved back in front of the membership read (the order before this revision)",
     """    if (groupChats && !(space.name && (await holdsEveryPeer(chat, space.name, search.peers)))) {
      continue;
    }
    if (!matchesSpaceName(space.displayName, spaceNameQuery)) continue;
""",
     """    if (!matchesSpaceName(space.displayName, spaceNameQuery)) continue;
    if (groupChats && !(space.name && (await holdsEveryPeer(chat, space.name, search.peers)))) {
      continue;
    }
"""),
    (H, "a membership read failure skips the group chat instead of failing the call",
     "(await holdsEveryPeer(chat, space.name, search.peers))",
     "(await holdsEveryPeer(chat, space.name, search.peers).catch(() => false))"),
    (C, "SPACE no longer renamed NAMED_SPACE",
     "space.spaceType === 'SPACE' ? 'NAMED_SPACE' : space.spaceType", "space.spaceType"),
    (C, "lastActiveTime no longer projected",
     "lastActiveTimestamp: space.lastActiveTime ?? undefined", "lastActiveTimestamp: undefined"),
    (C, "name match made case-sensitive",
     "(displayName ?? '').toLowerCase().includes(spaceNameQuery.toLowerCase())",
     "(displayName ?? '').includes(spaceNameQuery)"),
    (C, "name match made prefix-only",
     "(displayName ?? '').toLowerCase().includes(spaceNameQuery.toLowerCase())",
     "(displayName ?? '').toLowerCase().startsWith(spaceNameQuery.toLowerCase())"),
    (C, "invited members counted as joined",
     "state === 'JOINED' && member?.type === 'HUMAN'", "member?.type === 'HUMAN'"),
    (C, "Chat apps counted as people",
     "state === 'JOINED' && member?.type === 'HUMAN'", "state === 'JOINED'"),
    (C, "member emails compared case-sensitively",
     "emails.push(member.email.toLowerCase())", "emails.push(member.email)"),
    (C, "requested emails not lowercased",
     "emailAlias(email, 'Each participants entry').toLowerCase()", "emailAlias(email, 'Each participants entry')"),
    (C, "participant emails not validated",
     "emailAlias(email, 'Each participants entry').toLowerCase()", "email.toLowerCase()"),
    (C, "discoverableSpaces falls through to a normal listing",
     "  if (discoverableSpaces) {\n    throw", "  if (false) {\n    throw"),
    (C, "pendingInvites falls through to a normal listing",
     "  if (pendingInvites) {\n    throw", "  if (false) {\n    throw"),
    (C, "development mode with participants not refused as a combination",
     "if ((discoverableSpaces || pendingInvites) && peers.length > 0) {", "if (false) {"),
    (C, "both development modes together not refused as a combination",
     "if (discoverableSpaces && pendingInvites) {", "if (false) {"),
    (C, "page token accepted with a single participant",
     "  if (pageToken) {\n    throw", "  if (false) {\n    throw"),
    (C, "two participants treated as a direct message",
     "if (peers.length > 1) return", "if (peers.length > 2) return"),
    (C, "any HTTP status counts as not found",
     "return status === 404;", "return status !== undefined;"),
    (C, "404 on error.response.status not recognized",
     "(error as { status?: unknown }).status ??\n    (error as { response?: { status?: unknown } }).response?.status;",
     "(error as { status?: unknown }).status;"),
]

head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=root, capture_output=True, text=True).stdout.strip()
print(f"# mutation check at {head}")
print("# test command per mutant: bun test src/chat")
baseline = subprocess.run(["bun", "test", "src/chat"], cwd=root, capture_output=True, text=True)
print(f"# baseline (no mutation): exit {baseline.returncode}")
if baseline.returncode != 0:
    sys.exit("baseline is not green")

killed = survived = 0
for number, (path, label, old, new) in enumerate(MUTANTS, 1):
    full = f"{root}/{path}"
    original = open(full, encoding="utf-8").read()
    if original.count(old) != 1:
        sys.exit(f"mutant {number} ({label}): pattern occurs {original.count(old)} times in {path}")
    try:
        open(full, "w", encoding="utf-8").write(original.replace(old, new))
        run = subprocess.run(["bun", "test", "src/chat"], cwd=root, capture_output=True, text=True)
    finally:
        open(full, "w", encoding="utf-8").write(original)
    fails = [line.strip() for line in (run.stdout + run.stderr).split("\n") if line.strip().startswith("(fail)")]
    verdict = "killed" if run.returncode != 0 else "SURVIVED"
    killed += run.returncode != 0
    survived += run.returncode == 0
    print(f"{number:>2}. {verdict:<8} {path.split('/')[-1]:<16} {label}  [{len(fails)} failing test(s)]")
    for line in fails[:4]:
        print(f"      {line[:150]}")

dirty = subprocess.run(["git", "status", "--short", "--", "src"], cwd=root, capture_output=True, text=True).stdout
print(f"\n# {killed} killed, {survived} survived, of {len(MUTANTS)}")
print(f"# source restored: {'yes' if dirty == '' else 'NO: ' + dirty}")
sys.exit(0 if survived == 0 else 1)
