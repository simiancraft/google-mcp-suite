#!/usr/bin/env bash
# npm packlist and size at the head, against the limits in scripts/packlist.ts.
# Read-only apart from dist/, which bun run build already wrote; npm pack
# --dry-run writes no tarball and publishes nothing.
# Usage: D=<checkout of the head, installed and built> ./check-pack.sh
set -u
D=${D:?}
cd "$D" || exit 1
echo "# npm packlist and size at the head, against the limits in scripts/packlist.ts"
echo "# head: $(git rev-parse HEAD)"
echo "# bun: $(bun --version); npm: $(npm --version)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# dist/ built at the head with bun run build; npm pack --dry-run writes no tarball and publishes nothing"
echo
echo "\$ grep -nE 'const max(Files|Bytes)' scripts/packlist.ts"
grep -nE 'const max(Files|Bytes)' scripts/packlist.ts
echo
echo "\$ bun run check:pack"
bun run check:pack 2>&1; echo "[exit $?]"
echo
echo "\$ npm pack --dry-run --json (summarized)"
J=$(mktemp)
npm pack --dry-run --json 2>/dev/null > "$J"
python3 -I - "$J" <<'PY'
import json, sys, re
p = json.load(open(sys.argv[1]))[0]
src = open("scripts/packlist.ts").read()
mf = int(re.search(r"const maxFiles = ([\d_]+)", src).group(1).replace("_", ""))
mb = int(re.search(r"const maxBytes = ([\d_]+)", src).group(1).replace("_", ""))
print("entryCount: %d of a limit of %d" % (p["entryCount"], mf))
print("unpackedSize: %d bytes of a limit of %d" % (p["unpackedSize"], mb))
added = [f for f in p["files"] if re.match(r"dist/suite/(counts|write-counts)\.", f["path"])]
print("files this branch adds to the package (dist/suite/counts.* and dist/suite/write-counts.*): %d files, %d bytes" % (len(added), sum(f["size"] for f in added)))
for f in sorted(added, key=lambda f: f["path"]):
    print("   %s %d" % (f["path"], f["size"]))
PY
rm -f "$J"
echo "# tree afterwards: $(git status --porcelain | wc -l) changed files"
