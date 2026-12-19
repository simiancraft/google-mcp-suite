#!/usr/bin/env python3
"""Mutation check for the wording that carries create_conversation's confirmation and caller rules.

The server cannot ask the user anything, so these rules exist only as text in the
served definition. Each mutant deletes or flips one such sentence, or one hint, and
runs the Chat test folder. For a mutant of index.ts's description the committed
CAPABILITIES.md is left as it is, which is what an edit that forgets to regenerate
it looks like; a second pass regenerates it first, which is what a deliberate edit
looks like.

Usage: mutants-descriptions.py <checkout-dir>   (a throwaway checkout; files are rewritten in place)
"""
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
TEST = os.environ.get("MUTANT_TEST", "bun test src/chat").split()
print(f"# test command per mutant: {' '.join(TEST)}")
baseline = subprocess.run(TEST, cwd=root, capture_output=True, text=True)
print(f"# baseline (no mutation): exit {baseline.returncode}")
if baseline.returncode != 0:
    sys.exit("baseline is not green")
for number, (path, label, old, new, regenerate) in enumerate(MUTANTS, 1):
    count = open(f"{root}/{path}", encoding="utf-8").read().count(old)
    if count != 1:
        sys.exit(f"mutant {number} ({label}): pattern occurs {count} times in {path}")

killed = survived = 0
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
    fails = [line.strip() for line in (run.stdout + run.stderr).split("\n") if line.strip().startswith("(fail)")]
    verdict = "killed" if run.returncode != 0 else "SURVIVED"
    killed += run.returncode != 0
    survived += run.returncode == 0
    print(f"{number:>2}. {verdict:<8} {path.split('/')[-1]:<10} {label}  [{len(fails)} failing test(s)]")
    for line in fails[:4]:
        print(f"      {line[:150]}")

dirty = subprocess.run(["git", "status", "--short", "--", "src"], cwd=root, capture_output=True, text=True).stdout
print(f"\n# {killed} killed, {survived} survived, of {len(MUTANTS)}")
print(f"# source restored: {'yes' if dirty == '' else 'NO: ' + dirty}")
sys.exit(0 if survived == 0 else 1)
