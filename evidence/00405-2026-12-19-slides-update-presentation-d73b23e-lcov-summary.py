"""Summarize an lcov file: the given path prefixes file by file, then the total.

Usage: python3 -I lcov-summary.py coverage/lcov.info <prefix> [<prefix> ...]
"""
import sys

path, prefixes = sys.argv[1], sys.argv[2:]
files, cur = {}, None
for line in open(path, encoding="utf-8"):
    line = line.strip()
    if line.startswith("SF:"):
        cur = files.setdefault(line[3:], {"LF": 0, "LH": 0, "FNF": 0, "FNH": 0})
    elif cur is not None and line[:3] in ("LF:", "LH:") :
        cur[line[:2]] = int(line[3:])
    elif cur is not None and line[:4] in ("FNF:", "FNH:"):
        cur[line[:3]] = int(line[4:])
for name in sorted(files):
    if any(name.startswith(p) for p in prefixes):
        f = files[name]
        print(f"{name}: lines {f['LH']}/{f['LF']}, functions {f['FNH']}/{f['FNF']}")
tot = {k: sum(f[k] for f in files.values()) for k in ("LF", "LH", "FNF", "FNH")}
short = [n for n, f in files.items() if f["LH"] != f["LF"] or f["FNH"] != f["FNF"]]
print(f"all {len(files)} files: lines {tot['LH']}/{tot['LF']}, functions {tot['FNH']}/{tot['FNF']}")
print(f"files below 100%: {len(short)}")
