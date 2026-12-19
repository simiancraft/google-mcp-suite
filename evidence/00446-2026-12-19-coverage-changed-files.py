#!/usr/bin/env python3
"""Line and function coverage of the source files a head changes against a base, read from lcov.

Usage: coverage-changed-files.py <checkout at the head, with coverage/lcov.info> <base sha>
"""
import hashlib
import subprocess
import sys

root, base = sys.argv[1], sys.argv[2]
git = lambda *a: subprocess.run(["git", "-C", root, *a], capture_output=True, text=True, check=True).stdout
head = git("rev-parse", "HEAD").strip()
base_full = git("rev-parse", base).strip()
changed = [
    f
    for f in git("diff", "--name-only", base_full, head, "--", "src").split()
    if f.endswith(".ts") and not f.endswith(".test.ts")
]
raw = open(f"{root}/coverage/lcov.info", "rb").read()
records, cur = {}, None
for line in raw.decode().splitlines():
    if line.startswith("SF:"):
        cur = records.setdefault(line[3:], {"LF": 0, "LH": 0, "FNF": 0, "FNH": 0, "miss": []})
    elif cur is not None and line.startswith("DA:"):
        number, hits = line[3:].split(",")[:2]
        if int(hits) == 0:
            cur["miss"].append(number)
    elif cur is not None and line.split(":")[0] in ("LF", "LH", "FNF", "FNH"):
        key, value = line.split(":")
        cur[key] = int(value)
print(f"coverage/lcov.info written by `bun test --coverage --coverage-reporter=lcov` at {head} (the test step of the CI-steps run)")
print(f"sha256(lcov.info) = {hashlib.sha256(raw).hexdigest()}")
print()
print(f"source files changed against main (git diff --name-only {base_full[:7]} {head[:7]} -- src, tests and docs excluded):")
print()
print(f"{'file':<52}{'lines hit/found':>17}{'functions hit/found':>21}  uncovered lines")
for f in changed:
    r = records.get(f)
    if r is None:
        print(f"{f:<52}  NOT IN lcov.info")
        continue
    print(f"{f:<52}{str(r['LH']) + '/' + str(r['LF']):>17}{str(r['FNH']) + '/' + str(r['FNF']):>21}  {', '.join(r['miss']) or 'none'}")
total = lambda k: sum(r[k] for r in records.values())
print()
print(f"all {len(records)} files: {total('LH')}/{total('LF')} lines, {total('FNH')}/{total('FNF')} functions")
