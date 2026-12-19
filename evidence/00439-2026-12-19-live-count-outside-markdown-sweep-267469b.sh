#!/usr/bin/env bash
# Every tracked file at the head except CHANGELOG.md, bun.lock, and the
# generated CAPABILITIES.md files, searched for a live registry count typed
# without a marker: a count directly before operation(s), tool(s), or
# method(s) (up to two qualifying words between), and the suite total
# anywhere. Reads the commit, not the working tree. Read-only.
# Usage: D=<checkout of the head, installed> ./live-count-outside-markdown-sweep.sh
set -u
D=${D:?}
cd "$D" || exit 1
H=$(git rev-parse HEAD)
C=$(mktemp)
git show "$H:src/suite/counts.ts" >/dev/null || exit 1
bun -e 'import {counts} from "./src/suite/counts.ts"; console.log(JSON.stringify(counts))' > "$C"
NUMS=$(python3 -I -c 'import json,sys; print("|".join(str(n) for n in sorted(set(json.load(open(sys.argv[1])).values()), reverse=True)))' "$C")
SUITE=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["suite.operations"])' "$C")
echo "# Live registry counts typed without a marker, in every tracked file"
echo "# head: $H"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# live counts: $(python3 -I -c 'import json,sys; print(" ".join(f"{k}={v}" for k,v in json.load(open(sys.argv[1])).items()))' "$C")"
echo "# files searched: $(git ls-tree -r --name-only "$H" | grep -vE '^CHANGELOG.md$|^bun.lock$|CAPABILITIES.md$' | wc -l) of $(git ls-tree -r --name-only "$H" | wc -l) tracked (CHANGELOG.md, bun.lock, and the generated CAPABILITIES.md files left out)"
echo
echo "## 1. A live count ($NUMS) directly before operation(s), tool(s), or method(s), on a line with no marker"
git grep -nIE "\b($NUMS) ((curated|MCP|REST|GA|Drive|Gmail|Calendar|Docs|Sheets|self-describing|Google|shipped) ){0,2}(operations?|tools?|methods?)\b" "$H" -- . ':!CHANGELOG.md' ':!bun.lock' ':!*CAPABILITIES.md' | grep -v '<!-- count:' | sed "s/^$H://" | cut -c1-240 | sed 's/^/  /'
echo "  (end of list)"
echo
echo "## 2. The suite total ($SUITE) as a whole number anywhere, markers removed, binary files and SVG path data left out"
git grep -nIE "\b$SUITE\b" "$H" -- . ':!CHANGELOG.md' ':!bun.lock' ':!*CAPABILITIES.md' ':!*.svg' | sed "s/^$H://" | sed -E 's/<!-- count:[a-z.]+ -->//g' | cut -c1-240 | sed 's/^/  /'
echo "  (end of list)"
rm -f "$C"
