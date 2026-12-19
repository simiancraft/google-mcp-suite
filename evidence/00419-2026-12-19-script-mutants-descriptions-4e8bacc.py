#!/usr/bin/env python3
"""Mutation check for the wording a test pins in create_conversation's served definition.

The server cannot ask the user anything, so the confirmation rules exist only as
text in the served definition; the other sentences tell the calling agent what the
tool does to its inputs. Each mutant deletes or flips one such sentence, or one hint, and
runs the Chat test folder. For a mutant of index.ts's description the committed
CAPABILITIES.md is left as it is, which is what an edit that forgets to regenerate
it looks like; a second pass regenerates it first, which is what a deliberate edit
looks like.

Usage: mutants-descriptions.py <checkout-dir>   (a throwaway built checkout holding no-network.ts under
                                                 proof/; files are rewritten in place)
       MUTANT_TEST overrides the test command (default: the whole suite, with the network closed)
"""
import re
import subprocess
import sys

root = sys.argv[1]
S = "src/chat/tools/create_conversation/schema.ts"
I = "src/chat/tools/create_conversation/index.ts"

MUTANTS = [
    (S, "externalUserAllowed loses its confirmation sentence",
     " Setting this to true always requires the user's confirmation first.", "", False),
    (S, "historyOn loses its confirmation sentence",
     " Setting either value always requires the user's confirmation first.", "", False),
    (S, "members no longer says to leave the caller out",
     "Email addresses of the people to add, excluding the caller, at most 20 unique.",
     "Email addresses of the people to add, at most 20 unique.", False),
    (I, "the tool description loses its confirmation sentence (CAPABILITIES.md not regenerated)",
     " Confirm with the user before setting externalUserAllowed to true or giving historyOn.", "", False),
    (I, "the tool description loses its confirmation sentence (CAPABILITIES.md regenerated)",
     " Confirm with the user before setting externalUserAllowed to true or giving historyOn.", "", True),
    (S, "members no longer says the account's own address is left out",
     " The account's own address is left out if it is listed, before the members are counted.", "", False),
    (S, "members no longer says that case and Gmail dots never set two addresses apart",
     " Case never sets two addresses apart, and neither do the dots in a gmail.com address; on any other domain dots do.", "", False),
    (S, "members says dots never set two addresses apart on any domain",
     "and neither do the dots in a gmail.com address; on any other domain dots do.", "and neither do dots.", False),
    (S, "externalUserAllowed no longer says it is not sent for a consumer account",
     " It is not sent for a consumer (gmail.com) account, whose spaces admit any Chat user.", "", False),
    (S, "historyOn no longer says a direct message is never changed",
     " A direct message is never changed, because Google does not say whether one is new: it is returned when it already reports the requested state.", "", False),
    (I, "the tool description no longer says direct message history is never written (CAPABILITIES.md not regenerated)",
     " The history of a direct message is never written, since Google does not say whether one is new: with historyOn, a direct message that reports another state fails with FAILED_PRECONDITION, even when this call set it up.", "", False),
    (I, "the tool description no longer says direct message history is never written (CAPABILITIES.md regenerated)",
     " The history of a direct message is never written, since Google does not say whether one is new: with historyOn, a direct message that reports another state fails with FAILED_PRECONDITION, even when this call set it up.", "", True),
    (I, "idempotentHint flipped to true (which would let the server replay the call)",
     "idempotentHint: false,", "idempotentHint: true,", False),
    (I, "readOnlyHint flipped to true (which would let the server replay the call)",
     "readOnlyHint: false,", "readOnlyHint: true,", False),
    (I, "destructiveHint flipped to true",
     "destructiveHint: false,", "destructiveHint: true,", False),
    (I, "openWorldHint flipped to true",
     "openWorldHint: false,", "openWorldHint: true,", False),
    (I, "source cites another tool's page",
     "tools_list/create_conversation'", "tools_list/search_conversations'", False),
]

head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=root, capture_output=True, text=True).stdout.strip()
print(f"# description and hint mutation check at {head}")
import os
TEST = os.environ.get("MUTANT_TEST", "bun test --preload ./proof/no-network.ts").split()
print(f"# test command per mutant: {' '.join(TEST)}")
baseline = subprocess.run(TEST, cwd=root, capture_output=True, text=True)
print(f"# baseline (no mutation): exit {baseline.returncode}")
if baseline.returncode != 0:
    sys.exit("baseline is not green")
for number, (path, label, old, new, regenerate) in enumerate(MUTANTS, 1):
    count = open(f"{root}/{path}", encoding="utf-8").read().count(old)
    if count != 1:
        sys.exit(f"mutant {number} ({label}): pattern occurs {count} times in {path}")

killed = survived = invalid = 0
for number, (path, label, old, new, regenerate) in enumerate(MUTANTS, 1):
    full = f"{root}/{path}"
    original = open(full, encoding="utf-8").read()
    try:
        open(full, "w", encoding="utf-8").write(original.replace(old, new))
        if regenerate:
            subprocess.run(["bun", "run", "src/chat/capabilities.ts"], cwd=root, capture_output=True, text=True)
        run = subprocess.run(TEST, cwd=root, capture_output=True, text=True)
    finally:
        open(full, "w", encoding="utf-8").write(original)
        subprocess.run(["git", "checkout", "--", "src/chat/CAPABILITIES.md"], cwd=root)
    # bun can print a failure twice (in place and in its closing summary), so failing tests are counted by name.
    fails = list(dict.fromkeys(
        re.sub(r" \[[0-9.]+ms\]$", "", line.strip())
        for line in (run.stdout + run.stderr).split("\n") if line.strip().startswith("(fail)")))
    verdict = "SURVIVED" if run.returncode == 0 else ("killed" if fails else "INVALID")
    killed += verdict == "killed"
    survived += verdict == "SURVIVED"
    invalid += verdict == "INVALID"
    print(f"{number:>2}. {verdict:<8} {path.split('/')[-1]:<10} {label}  [{len(fails)} distinct failing test(s)]")
    for line in fails[:4]:
        print(f"      {line[:150]}")

dirty = subprocess.run(["git", "status", "--short", "--", "src"], cwd=root, capture_output=True, text=True).stdout
print(f"\n# {killed} killed, {survived} survived, {invalid} invalid, of {len(MUTANTS)}")
print(f"# source restored: {'yes' if dirty == '' else 'NO: ' + dirty}")
sys.exit(0 if survived == 0 and invalid == 0 else 1)
