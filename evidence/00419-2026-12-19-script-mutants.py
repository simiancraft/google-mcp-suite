#!/usr/bin/env python3
"""Mutation check for create_conversation.

Applies one small behavioral mutation at a time to the source at the commit under
proof, runs the Chat test folder, and records whether the tests notice. The
source file is restored after every mutant. A mutant the tests fail on is
"killed"; one they pass on "survived" (a behavior no test pins).

Usage: mutants.py <checkout-dir>   (a throwaway checkout; files are rewritten in place)
"""
import subprocess
import sys

root = sys.argv[1]
H = "src/chat/tools/create_conversation/handler.ts"
C = "src/chat/lib/conversation.ts"

MUTANTS = [
    # --- handler.ts: lookups -------------------------------------------------
    (H, "HTTP 404 on the direct message lookup propagates as an error",
     "if (isNotFound(error)) return undefined;", ""),
    (H, "every direct message lookup error is taken as a miss, so setup runs",
     "if (isNotFound(error)) return undefined;", "if (error) return undefined;"),
    (H, "group chat lookup without the expanded view",
     "spaceView: 'SPACE_VIEW_EXPANDED',", ""),
    (H, "group chat lookup page size changed",
     "pageSize: 30,", "pageSize: 100,"),
    (H, "only the first group chat page is read",
     "} while (pageToken);", "} while (false);"),
    (H, "group chat page token never sent",
     "          pageSize: 30,\n          pageToken,\n", "          pageSize: 30,\n"),
    (H, "group chat head count does not include the caller",
     "exactGroupChat(data.spaces ?? [], existing.users.length)",
     "exactGroupChat(data.spaces ?? [], existing.users.length - 1)"),
    (H, "an exact group chat is never reused",
     "if (match) return match;", ""),
    # --- handler.ts: reuse and writes ---------------------------------------
    (H, "an existing conversation is returned whatever history was asked for",
     "if (found) return projectConversation(reusableConversation(found, history));",
     "if (found) return projectConversation(found);"),
    (H, "an existing conversation is ignored and setup always runs",
     "if (found) return projectConversation(reusableConversation(found, history));", ""),
    (H, "an existing conversation with another history is patched instead of refused",
     "if (found) return projectConversation(reusableConversation(found, history));",
     "if (found) { if (history !== undefined && found.name) await chat.spaces.patch({ name: found.name, updateMask: 'space_history_state', requestBody: { spaceHistoryState: history } }); return projectConversation(found); }"),
    (H, "history is never written",
     "if (history !== undefined) {", "if (false) {"),
    (H, "history is written even when historyOn is omitted",
     "if (history !== undefined) {", "if (true) {"),
    (H, "update mask widened to a second field",
     "updateMask: 'space_history_state',", "updateMask: 'space_history_state,display_name',"),
    (H, "update mask is the wildcard",
     "updateMask: 'space_history_state',", "updateMask: '*',"),
    (H, "patch body carries a second field",
     "requestBody: { spaceHistoryState: history },",
     "requestBody: { spaceHistoryState: history, displayName: created.displayName },"),
    (H, "a history failure after setup is swallowed and the call succeeds",
     "    } catch (error) {\n      throw new Error(\n        `Setting message history",
     "    } catch (error) {\n      return projectConversation(created);\n      throw new Error(\n        `Setting message history"),
    (H, "a history failure after setup is retried once",
     "    } catch (error) {\n      throw new Error(\n        `Setting message history",
     "    } catch (error) {\n      await chat.spaces.patch({ name: created.name, updateMask: 'space_history_state', requestBody: { spaceHistoryState: history } }).catch(() => undefined);\n      throw new Error(\n        `Setting message history"),
    (H, "a history failure drops the original error as cause",
     "{ cause: error },", ""),
    (H, "a history failure no longer names the created conversation",
     "failed after the conversation ${created.name} was set up", "failed after the conversation was set up"),
    (H, "a setup reply with no name is patched anyway",
     "if (!created.name) {", "if (false) {"),
    (H, "setup carries a requestId",
     "chat.spaces.setup({ requestBody: setup })", "chat.spaces.setup({ requestId: 'fixed', requestBody: setup })"),
    (H, "setup is repeated when it fails",
     "const { data: created } = await chat.spaces.setup({ requestBody: setup });",
     "const { data: created } = await chat.spaces.setup({ requestBody: setup }).catch(() => chat.spaces.setup({ requestBody: setup }));"),
    (H, "the raw Space is returned instead of the Conversation projection",
     "  return projectConversation(created);\n}", "  return created as never;\n}"),
    # --- lib/conversation.ts: limits and members ----------------------------
    (C, "member limit raised to 21",
     "const MAX_MEMBERS = 20;", "const MAX_MEMBERS = 21;"),
    (C, "display name limit raised to 129",
     "const MAX_DISPLAY_NAME = 128;", "const MAX_DISPLAY_NAME = 129;"),
    (C, "display name limit lowered to 127",
     "const MAX_DISPLAY_NAME = 128;", "const MAX_DISPLAY_NAME = 127;"),
    (C, "description limit raised to 4097",
     "const MAX_DESCRIPTION = 4096;", "const MAX_DESCRIPTION = 4097;"),
    (C, "description limit never checked",
     "if (description && Array.from(description).length > MAX_DESCRIPTION) {", "if (false) {"),
    (C, "display name counted in UTF-16 units instead of code points",
     "Array.from(displayName).length > MAX_DISPLAY_NAME", "displayName.length > MAX_DISPLAY_NAME"),
    (C, "member emails not lowercased",
     "emailAlias(email, 'Each members entry').toLowerCase()", "emailAlias(email, 'Each members entry')"),
    (C, "member emails not validated",
     "emailAlias(email, 'Each members entry').toLowerCase()", "email.toLowerCase()"),
    (C, "members not deduplicated",
     "  const users = [\n    ...new Set(\n      (args.members ?? []).map(\n        (email) => `users/${emailAlias(email, 'Each members entry').toLowerCase()}`,\n      ),\n    ),\n  ];",
     "  const users = (args.members ?? []).map(\n        (email) => `users/${emailAlias(email, 'Each members entry').toLowerCase()}`,\n      );"),
    (C, "members named by bare email, without users/",
     "(email) => `users/${emailAlias(email, 'Each members entry').toLowerCase()}`",
     "(email) => `${emailAlias(email, 'Each members entry').toLowerCase()}`"),
    (C, "members sent as BOT",
     "member: { name, type: 'HUMAN' }", "member: { name, type: 'BOT' }"),
    # --- lib/conversation.ts: named space body ------------------------------
    (C, "externalUserAllowed false is sent",
     "externalUserAllowed: externalUserAllowed || undefined,", "externalUserAllowed,"),
    (C, "externalUserAllowed is always sent as true",
     "externalUserAllowed: externalUserAllowed || undefined,", "externalUserAllowed: true,"),
    (C, "description dropped from the named space",
     "spaceDetails: description ? { description } : undefined,", "spaceDetails: undefined,"),
    (C, "an empty memberships list is sent",
     "memberships: memberships.length > 0 ? memberships : undefined,", "memberships,"),
    (C, "named space sent as GROUP_CHAT",
     "spaceType: 'SPACE',", "spaceType: 'GROUP_CHAT',"),
    # --- lib/conversation.ts: which kind ------------------------------------
    (C, "description allowed without a display name",
     "if (description || externalUserAllowed) {", "if (externalUserAllowed) {"),
    (C, "externalUserAllowed true allowed without a display name",
     "if (description || externalUserAllowed) {", "if (description) {"),
    (C, "no display name and no members is not refused",
     "if (peer === undefined) throw new Error('Provide displayName, members, or both.');", ""),
    (C, "a direct message is always looked up first",
     "existing: history === undefined ? { kind: 'none' } : { kind: 'directMessage', name: peer },",
     "existing: { kind: 'directMessage', name: peer },"),
    (C, "a direct message is never looked up, even with history",
     "existing: history === undefined ? { kind: 'none' } : { kind: 'directMessage', name: peer },",
     "existing: { kind: 'none' },"),
    (C, "direct message set up as an app DM (singleUserBotDm true)",
     "singleUserBotDm: false", "singleUserBotDm: true"),
    (C, "two members make a direct message",
     "if (users.length === 1) {", "if (users.length <= 2) {"),
    (C, "a group chat is never looked up",
     "existing: { kind: 'groupChats', users },", "existing: { kind: 'none' },"),
    (C, "group chat sent as SPACE",
     "setup: { space: { spaceType: 'GROUP_CHAT' }, memberships },",
     "setup: { space: { spaceType: 'SPACE' }, memberships },"),
    # --- lib/conversation.ts: history ---------------------------------------
    (C, "history states swapped",
     "return historyOn ? 'HISTORY_ON' : 'HISTORY_OFF';", "return historyOn ? 'HISTORY_OFF' : 'HISTORY_ON';"),
    (C, "historyOn false treated as omitted",
     "if (historyOn === undefined) return undefined;", "if (!historyOn) return undefined;"),
    # --- lib/conversation.ts: exact match and reuse -------------------------
    (C, "a group chat with no member count is skipped instead of refused",
     "    if (typeof people !== 'number') {", "    if (typeof people !== 'number') continue;\n    if (false) {"),
    (C, "a group chat missing people is accepted",
     "if (people === others + 1) return space;", "if (people <= others + 1) return space;"),
    (C, "a group chat with extra people is accepted",
     "if (people === others + 1) return space;", "if (people >= others + 1) return space;"),
    (C, "the caller is not counted in the head count",
     "if (people === others + 1) return space;", "if (people === others) return space;"),
    (C, "a history conflict on an existing conversation is ignored",
     "if (history !== undefined && space.spaceHistoryState !== history) {", "if (false) {"),
    (C, "an existing conversation with no history state is taken as matching",
     "if (history !== undefined && space.spaceHistoryState !== history) {",
     "if (history !== undefined && space.spaceHistoryState && space.spaceHistoryState !== history) {"),
    (C, "the conflict error loses its FAILED_PRECONDITION prefix",
     "`FAILED_PRECONDITION: the existing conversation", "`the existing conversation"),
]

head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=root, capture_output=True, text=True).stdout.strip()
print(f"# mutation check at {head}")
print("# test command per mutant: bun test src/chat")
baseline = subprocess.run(["bun", "test", "src/chat"], cwd=root, capture_output=True, text=True)
print(f"# baseline (no mutation): exit {baseline.returncode}")
if baseline.returncode != 0:
    sys.exit("baseline is not green")

for number, (path, label, old, new) in enumerate(MUTANTS, 1):
    count = open(f"{root}/{path}", encoding="utf-8").read().count(old)
    if count != 1:
        sys.exit(f"mutant {number} ({label}): pattern occurs {count} times in {path}")

killed = survived = 0
for number, (path, label, old, new) in enumerate(MUTANTS, 1):
    full = f"{root}/{path}"
    original = open(full, encoding="utf-8").read()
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
