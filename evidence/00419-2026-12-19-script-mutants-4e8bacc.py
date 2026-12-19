#!/usr/bin/env python3
"""Mutation check for create_conversation.

Applies one small behavioral mutation at a time to the source at the commit under
proof, runs the test command, and records whether the tests notice. The source
file is restored after every mutant. A mutant the tests fail on is "killed"; one
they pass on "survived" (a behavior no test pins).

A mutant can change what the code reaches for, so the suite runs with the
no-network preload beside this file, which refuses any request that does not go
to loopback. A mutant that is "killed" without a single failing test (a file
that no longer loads) is reported as INVALID and counts as a failure of this
script, not as a kill.

Usage: mutants.py <checkout-dir>   (a throwaway built checkout holding this file and
                                    no-network.ts under proof/; files are rewritten in place)
       MUTANT_TEST overrides the test command (default: the whole suite)
"""
import os
import re
import subprocess
import sys

root = sys.argv[1]
H = "src/chat/tools/create_conversation/handler.ts"
C = "src/chat/lib/conversation.ts"
A = "src/chat/lib/account.ts"
S = "src/chat/service.ts"

FOUND = "if (found) return projectConversation(reusableConversation(found, history, 'found'));"
SET_UP = "if (!provenNew) return projectConversation(reusableConversation(created, history, 'setUp'));"
PRESENCE = "if (description !== undefined || externalUserAllowed !== undefined) {"
EXTERNAL = "externalUserAllowed: (space.externalUserAllowed && !account.consumer) || undefined,"
LOWER = "const address = emailAlias(email, 'Each members entry').toLowerCase();"
ONCE = "if (!people.has(person)) people.set(person, address);"
CALLER = "    .filter((email) => personKey(email) !== caller)\n"
GMAIL = "const GMAIL_ADDRESS = /^(.*)@(?:gmail|googlemail)\\.com$/;"
CONSUMER = "consumer: GMAIL_ADDRESS.test(address)"
KEY = "return username === undefined ? address : `${username.replace(/\\./g, '')}@gmail.com`;"
KEY_LOWER = "export function personKey(email: string): string {\n  const address = email.toLowerCase();"

# (file, label, [(old, new), ...]); every old text must occur exactly once in the file.
MUTANTS = [
    # --- handler.ts: lookups -------------------------------------------------
    (H, "HTTP 404 on the direct message lookup propagates as an error",
     [("if (isNotFound(error)) return undefined;", "")]),
    (H, "every direct message lookup error is taken as a miss, so setup runs",
     [("if (isNotFound(error)) return undefined;", "if (error) return undefined;")]),
    (H, "group chat lookup without the expanded view",
     [("spaceView: 'SPACE_VIEW_EXPANDED',", "")]),
    (H, "group chat lookup page size changed",
     [("pageSize: 30,", "pageSize: 100,")]),
    (H, "only the first group chat page is read",
     [("} while (pageToken);", "} while (false);")]),
    (H, "group chat page token never sent",
     [("          pageSize: 30,\n          pageToken,\n", "          pageSize: 30,\n")]),
    (H, "group chat head count does not include the caller",
     [("exactGroupChat(data.spaces ?? [], existing.users.length)",
       "exactGroupChat(data.spaces ?? [], existing.users.length - 1)")]),
    (H, "an exact group chat is never reused",
     [("if (match) return match;", "")]),
    # --- handler.ts: reuse and writes ---------------------------------------
    (H, "an existing conversation is returned whatever history was asked for",
     [(FOUND, "if (found) return projectConversation(found);")]),
    (H, "an existing conversation is ignored and setup always runs",
     [(FOUND, "")]),
    (H, "an existing conversation with another history is patched instead of refused",
     [(FOUND, "if (found) { if (history !== undefined && found.name) await chat.spaces.patch({ name: found.name, updateMask: 'space_history_state', requestBody: { spaceHistoryState: history } }); return projectConversation(found); }")]),
    (H, "a direct message set up by this call has its history written (the guard is removed)",
     [(SET_UP, "")]),
    (H, "a direct message set up by this call has its history written unless it already matches",
     [(SET_UP, "if (!provenNew && (history === undefined || created.spaceHistoryState === history)) return projectConversation(created);")]),
    (H, "a direct message set up by this call is returned whatever history was asked for",
     [(SET_UP, "if (!provenNew) return projectConversation(created);")]),
    (H, "a direct message set up by this call is refused as if a lookup had found it",
     [("reusableConversation(created, history, 'setUp')", "reusableConversation(created, history, 'found')")]),
    (H, "history is never written",
     [("if (history !== undefined) {", "if (false) {")]),
    (H, "history is written even when historyOn is omitted",
     [("if (history !== undefined) {", "if (true) {")]),
    (H, "update mask widened to a second field",
     [("updateMask: 'space_history_state',", "updateMask: 'space_history_state,display_name',")]),
    (H, "update mask is the wildcard",
     [("updateMask: 'space_history_state',", "updateMask: '*',")]),
    (H, "patch body carries a second field",
     [("requestBody: { spaceHistoryState: history },",
       "requestBody: { spaceHistoryState: history, displayName: created.displayName },")]),
    (H, "a history failure after setup is swallowed and the call succeeds",
     [("    } catch (error) {\n      throw new Error(\n        `Setting message history",
       "    } catch (error) {\n      return projectConversation(created);\n      throw new Error(\n        `Setting message history")]),
    (H, "a history failure after setup is retried once",
     [("    } catch (error) {\n      throw new Error(\n        `Setting message history",
       "    } catch (error) {\n      await chat.spaces.patch({ name: created.name, updateMask: 'space_history_state', requestBody: { spaceHistoryState: history } }).catch(() => undefined);\n      throw new Error(\n        `Setting message history")]),
    (H, "a history failure drops the original error as cause",
     [("{ cause: error },", "")]),
    (H, "a history failure no longer names the created conversation",
     [("failed after the conversation ${created.name} was set up", "failed after the conversation was set up")]),
    (H, "a setup reply with no name is patched anyway",
     [("if (!created.name) {", "if (false) {")]),
    (H, "setup carries a requestId",
     [("chat.spaces.setup({ requestBody: setup })", "chat.spaces.setup({ requestId: 'fixed', requestBody: setup })")]),
    (H, "setup is repeated when it fails",
     [("const { data: created } = await chat.spaces.setup({ requestBody: setup });",
       "const { data: created } = await chat.spaces.setup({ requestBody: setup }).catch(() => chat.spaces.setup({ requestBody: setup }));")]),
    (H, "the raw Space is returned instead of the Conversation projection",
     [("  return projectConversation(created);\n}", "  return created as never;\n}")]),
    # --- handler.ts: the account read ----------------------------------------
    (H, "the account is read before the options are checked",
     [("  const options = conversationOptions(args);\n",
       "  const account = await chat.account();\n  const options = conversationOptions(args);\n"),
      ("    await chat.account(),\n", "    account,\n")]),
    (H, "the account is read twice per call",
     [("    await chat.account(),\n", "    (await chat.account(), await chat.account()),\n")]),
    (H, "the account is never read: a fixed address stands in for it",
     [("    await chat.account(),\n", "    { email: 'nobody@example.invalid', consumer: false },\n")]),
    # --- lib/conversation.ts: limits and members ----------------------------
    (C, "member limit raised to 21",
     [("const MAX_MEMBERS = 20;", "const MAX_MEMBERS = 21;")]),
    (C, "member limit lowered to 19",
     [("const MAX_MEMBERS = 20;", "const MAX_MEMBERS = 19;")]),
    (C, "display name limit raised to 129",
     [("const MAX_DISPLAY_NAME = 128;", "const MAX_DISPLAY_NAME = 129;")]),
    (C, "display name limit lowered to 127",
     [("const MAX_DISPLAY_NAME = 128;", "const MAX_DISPLAY_NAME = 127;")]),
    (C, "description limit raised to 4097",
     [("const MAX_DESCRIPTION = 4096;", "const MAX_DESCRIPTION = 4097;")]),
    (C, "description limit lowered to 4095",
     [("const MAX_DESCRIPTION = 4096;", "const MAX_DESCRIPTION = 4095;")]),
    (C, "description limit never checked",
     [("if (description !== undefined && Array.from(description).length > MAX_DESCRIPTION) {", "if (false) {")]),
    (C, "display name counted in UTF-16 units instead of code points",
     [("const nameLength = Array.from(displayName).length;", "const nameLength = displayName.length;")]),
    (C, "description counted in UTF-16 units instead of code points",
     [("Array.from(description).length > MAX_DESCRIPTION", "description.length > MAX_DESCRIPTION")]),
    (C, "member emails not lowercased",
     [(LOWER, "const address = emailAlias(email, 'Each members entry');")]),
    (C, "member emails not validated",
     [(LOWER, "const address = email.toLowerCase();")]),
    (C, "members not deduplicated",
     [(ONCE, "people.set(String(people.size), address);")]),
    (C, "members named by bare email, without users/",
     [(".map((email) => `users/${email}`);", ".map((email) => email);")]),
    (C, "members sent as BOT",
     [("member: { name, type: 'HUMAN' }", "member: { name, type: 'BOT' }")]),
    # --- lib/conversation.ts: option presence -------------------------------
    (C, "an empty displayName is accepted as a named space",
     [("if (nameLength === 0 || nameLength > MAX_DISPLAY_NAME) {", "if (nameLength > MAX_DISPLAY_NAME) {")]),
    (C, "an empty displayName counts as absent (truthiness, not presence)",
     [("  if (displayName === undefined) {", "  if (!displayName) {")]),
    (C, "description and externalUserAllowed judged by truthiness without a display name",
     [(PRESENCE, "if (description || externalUserAllowed) {")]),
    (C, "an empty description allowed without a display name",
     [(PRESENCE, "if (description || externalUserAllowed !== undefined) {")]),
    (C, "externalUserAllowed false allowed without a display name",
     [(PRESENCE, "if (description !== undefined || externalUserAllowed) {")]),
    (C, "any description allowed without a display name",
     [(PRESENCE, "if (externalUserAllowed !== undefined) {")]),
    (C, "any externalUserAllowed allowed without a display name",
     [(PRESENCE, "if (description !== undefined) {")]),
    (C, "no display name and no members is not refused by the options check",
     [("if (members.length === 0) throw new Error('Provide displayName, members, or both.');", "")]),
    # --- lib/conversation.ts: the caller ------------------------------------
    (C, "the account's own address is not taken out of the members",
     [(CALLER, "")]),
    (C, "the member limit counts the account's own address",
     [("  if (users.length > MAX_MEMBERS) {", "  if (options.members.length > MAX_MEMBERS) {")]),
    (C, "members that name only the account are not refused",
     [("  if (peer === undefined) {", "  if (false) {")]),
    # --- lib/conversation.ts: named space body ------------------------------
    (C, "externalUserAllowed false is sent",
     [(EXTERNAL, "externalUserAllowed: space.externalUserAllowed && !account.consumer,")]),
    (C, "externalUserAllowed is always sent as true",
     [(EXTERNAL, "externalUserAllowed: true,")]),
    (C, "externalUserAllowed true is sent for a consumer account (the guard is removed)",
     [(EXTERNAL, "externalUserAllowed: space.externalUserAllowed || undefined,")]),
    (C, "externalUserAllowed true is sent only for a consumer account (the guard is inverted)",
     [(EXTERNAL, "externalUserAllowed: (space.externalUserAllowed && account.consumer) || undefined,")]),
    (C, "description dropped from the named space",
     [("spaceDetails: space.description ? { description: space.description } : undefined,", "spaceDetails: undefined,")]),
    (C, "an empty description is sent",
     [("spaceDetails: space.description ? { description: space.description } : undefined,",
       "spaceDetails: { description: space.description },")]),
    (C, "an empty memberships list is sent",
     [("memberships: memberships.length > 0 ? memberships : undefined,", "memberships,")]),
    (C, "named space sent as GROUP_CHAT",
     [("          spaceType: 'SPACE',", "          spaceType: 'GROUP_CHAT',")]),
    # --- lib/conversation.ts: which kind ------------------------------------
    (C, "a direct message is always looked up first",
     [("existing: history === undefined ? { kind: 'none' } : { kind: 'directMessage', name: peer },",
       "existing: { kind: 'directMessage', name: peer },")]),
    (C, "a direct message is never looked up, even with history",
     [("existing: history === undefined ? { kind: 'none' } : { kind: 'directMessage', name: peer },",
       "existing: { kind: 'none' },")]),
    (C, "direct message set up as an app DM (singleUserBotDm true)",
     [("singleUserBotDm: false", "singleUserBotDm: true")]),
    (C, "two members make a direct message",
     [("if (users.length === 1) {", "if (users.length <= 2) {")]),
    (C, "a group chat is never looked up",
     [("existing: { kind: 'groupChats', users },", "existing: { kind: 'none' },")]),
    (C, "group chat sent as SPACE",
     [("setup: { space: { spaceType: 'GROUP_CHAT' }, memberships },",
       "setup: { space: { spaceType: 'SPACE' }, memberships },")]),
    # --- lib/conversation.ts: what counts as provably new -------------------
    (C, "a direct message counts as provably new, so its history is written",
     [("\n      provenNew: false,", "\n      provenNew: true,")]),
    (C, "a group chat this call set up does not count as new, so its history is not written",
     [("\n    provenNew: true,", "\n    provenNew: false,")]),
    (C, "a named space this call set up does not count as new, so its history is not written",
     [("\n      provenNew: true,", "\n      provenNew: false,")]),
    # --- lib/conversation.ts: history ---------------------------------------
    (C, "history states swapped",
     [("return historyOn ? 'HISTORY_ON' : 'HISTORY_OFF';", "return historyOn ? 'HISTORY_OFF' : 'HISTORY_ON';")]),
    (C, "historyOn false treated as omitted",
     [("if (historyOn === undefined) return undefined;", "if (!historyOn) return undefined;")]),
    # --- lib/conversation.ts: exact match and reuse -------------------------
    (C, "a group chat with no member count is skipped instead of refused",
     [("    if (typeof people !== 'number') {", "    if (typeof people !== 'number') continue;\n    if (false) {")]),
    (C, "a group chat missing people is accepted",
     [("if (people === others + 1) return space;", "if (people <= others + 1) return space;")]),
    (C, "a group chat with extra people is accepted",
     [("if (people === others + 1) return space;", "if (people >= others + 1) return space;")]),
    (C, "the caller is not counted in the head count",
     [("if (people === others + 1) return space;", "if (people === others) return space;")]),
    (C, "a history conflict is ignored",
     [("if (history !== undefined && space.spaceHistoryState !== history) {", "if (false) {")]),
    (C, "a conversation with no history state is taken as matching",
     [("if (history !== undefined && space.spaceHistoryState !== history) {",
       "if (history !== undefined && space.spaceHistoryState && space.spaceHistoryState !== history) {")]),
    (C, "a conversation with HISTORY_STATE_UNSPECIFIED is taken as matching",
     [("if (history !== undefined && space.spaceHistoryState !== history) {",
       "if (history !== undefined && space.spaceHistoryState !== 'HISTORY_STATE_UNSPECIFIED' && space.spaceHistoryState !== history) {")]),
    (C, "the conflict error for an existing conversation loses its FAILED_PRECONDITION prefix",
     [("? `FAILED_PRECONDITION: the existing conversation", "? `the existing conversation")]),
    (C, "the conflict error for a direct message that was set up loses its FAILED_PRECONDITION prefix",
     [(": `FAILED_PRECONDITION: the direct message", ": `the direct message")]),
    # --- lib/account.ts -----------------------------------------------------
    (A, "the account's address is not lowercased",
     [("export function chatAccount(email: string): ChatAccount {\n  const address = email.toLowerCase();",
       "export function chatAccount(email: string): ChatAccount {\n  const address = email;")]),
    (A, "the consumer rule matches any domain that begins with gmail.com",
     [(CONSUMER, "consumer: /^(.*)@(?:gmail|googlemail)\\.com/.test(address)")]),
    (A, "the consumer rule matches any domain that ends with gmail.com",
     [(CONSUMER, "consumer: /^(.*)(?:gmail|googlemail)\\.com$/.test(address)")]),
    (A, "googlemail.com is not a consumer domain",
     [(CONSUMER, "consumer: /^(.*)@gmail\\.com$/.test(address)")]),
    (A, "no account is a consumer account",
     [(CONSUMER, "consumer: false")]),
    (A, "every account is a consumer account",
     [(CONSUMER, "consumer: true")]),
    # --- the comparison key: who is the account, and who is one person ------
    (C, "the account is told from a member by exact address, not by the comparison key",
     [(CALLER, "    .filter((email) => email !== account.email)\n")]),
    (C, "two members are one person only when their lowercased addresses are equal",
     [("const person = personKey(address);", "const person = address;")]),
    (C, "the last spelling given of a person is the one sent, not the first",
     [(ONCE, "people.set(person, address);")]),
    (C, "the comparison key is sent in place of the spelling given",
     [(ONCE, "if (!people.has(person)) people.set(person, person);")]),
    (A, "dots are removed from the username on every domain",
     [(KEY, "return `${(/^(.*)@/.exec(address)?.[1] ?? '').replace(/\\./g, '')}${address.slice(address.lastIndexOf('@'))}`;")]),
    (A, "dots are kept in a Gmail username",
     [(KEY, "return username === undefined ? address : `${username}@gmail.com`;")]),
    (A, "only the first dot is removed from a Gmail username",
     [(KEY, "return username === undefined ? address : `${username.replace(/\\./, '')}@gmail.com`;")]),
    (A, "googlemail.com and gmail.com are two domains in the comparison key",
     [(KEY, "return username === undefined ? address : `${username.replace(/\\./g, '')}${address.slice(address.lastIndexOf('@'))}`;")]),
    (A, "the comparison key is not lowercased",
     [(KEY_LOWER, "export function personKey(email: string): string {\n  const address = email;")]),
    (A, "the comparison key takes any domain that begins with gmail.com for Gmail",
     [(GMAIL, "const GMAIL_ADDRESS = /^(.*)@(?:gmail|googlemail)\\.com/;")]),
    (A, "the comparison key takes any domain that ends with gmail.com for Gmail",
     [(GMAIL, "const GMAIL_ADDRESS = /^(.*)(?:gmail|googlemail)\\.com$/;")]),
    (A, "the comparison key takes a subdomain of gmail.com for Gmail",
     [(GMAIL, "const GMAIL_ADDRESS = /^(.*)@(?:.*\\.)?(?:gmail|googlemail)\\.com$/;")]),
    (A, "googlemail.com is not Gmail at all, for the key and for the consumer rule",
     [(GMAIL, "const GMAIL_ADDRESS = /^(.*)@(?:gmail)\\.com$/;")]),
    (A, "a +tag suffix is removed from a Gmail username in the comparison key (the code keeps it; COVERAGE.md says it is not folded)",
     [(KEY, "return username === undefined ? address : `${username.replace(/\\./g, '').replace(/\\+.*$/, '')}@gmail.com`;")]),
    # --- service.ts: where the account comes from ---------------------------
    (S, "the account is a constant instead of a Gmail profile read",
     [("account: async () => chatAccount(await grantedEmail(auth)),",
       "account: async () => chatAccount('someone@example.org'),")]),
    (S, "the account is read once when the client is built, not per call",
     [("    return {\n      ...chat({ version: 'v1', auth }),\n      account: async () => chatAccount(await grantedEmail(auth)),\n    };",
       "    const read = chatAccount(await grantedEmail(auth));\n    return {\n      ...chat({ version: 'v1', auth }),\n      account: async () => read,\n    };")]),
    (S, "the client is built without the account reader",
     [("      account: async () => chatAccount(await grantedEmail(auth)),\n", "")]),
]

TEST = os.environ.get("MUTANT_TEST", "bun test --preload ./proof/no-network.ts").split()
head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=root, capture_output=True, text=True).stdout.strip()
print(f"# mutation check at {head}")
print(f"# test command per mutant: {' '.join(TEST)}")
baseline = subprocess.run(TEST, cwd=root, capture_output=True, text=True)
print(f"# baseline (no mutation): exit {baseline.returncode}")
if baseline.returncode != 0:
    sys.exit("baseline is not green")

for number, (path, label, edits) in enumerate(MUTANTS, 1):
    text = open(f"{root}/{path}", encoding="utf-8").read()
    for old, _new in edits:
        if text.count(old) != 1:
            sys.exit(f"mutant {number} ({label}): pattern occurs {text.count(old)} times in {path}: {old!r}")

killed = survived = invalid = 0
for number, (path, label, edits) in enumerate(MUTANTS, 1):
    full = f"{root}/{path}"
    original = open(full, encoding="utf-8").read()
    mutated = original
    for old, new in edits:
        mutated = mutated.replace(old, new)
    try:
        open(full, "w", encoding="utf-8").write(mutated)
        run = subprocess.run(TEST, cwd=root, capture_output=True, text=True)
    finally:
        open(full, "w", encoding="utf-8").write(original)
    # bun can print a failure twice (in place and in its closing summary), so failing tests are counted by name.
    fails = list(dict.fromkeys(
        re.sub(r" \[[0-9.]+ms\]$", "", line.strip())
        for line in (run.stdout + run.stderr).split("\n") if line.strip().startswith("(fail)")))
    verdict = "SURVIVED" if run.returncode == 0 else ("killed" if fails else "INVALID")
    killed += verdict == "killed"
    survived += verdict == "SURVIVED"
    invalid += verdict == "INVALID"
    print(f"{number:>2}. {verdict:<8} {path.split('/')[-1]:<16} {label}  [{len(fails)} distinct failing test(s)]")
    for line in fails[:4]:
        print(f"      {line[:150]}")

dirty = subprocess.run(["git", "status", "--short", "--", "src"], cwd=root, capture_output=True, text=True).stdout
print(f"\n# {killed} killed, {survived} survived, {invalid} invalid, of {len(MUTANTS)}")
print(f"# source restored: {'yes' if dirty == '' else 'NO: ' + dirty}")
sys.exit(0 if survived == 0 and invalid == 0 else 1)
