#!/usr/bin/env bash
# Guard drills: what the test and the script do with a stale count, a marker
# that opens a line, and an unknown key; then the limits: what nothing catches.
# Runs in a scratch checkout of the head; restores the tree after each case.
set -u
D=${D:?set D to a scratch checkout of the head (git worktree add --detach <dir> <sha>; bun install --frozen-lockfile; bun run build)}
P=${P:-$(mktemp -d)}
# bun 1.4.5 (the version CI pins) must be first on PATH
cd "$D" || exit 1
fails() { awk '/^\(fail\)/ {t=$0; sub(/^\(fail\) /,"",t); sub(/ \[[0-9.]+ms\]$/,"",t); if (!seen[t]++) print "      " t}'; }
summary() { grep -E '^ *[0-9]+ (pass|fail)$' | tr -s ' ' | tr '\n' ';'; }
check() {
  out=$(bun test src/suite/counts.test.ts 2>&1)
  echo "  bun test src/suite/counts.test.ts: $(echo "$out" | summary)"
  echo "$out" | fails
  out=$(bun run src/suite/write-counts.ts 2>&1); code=$?
  echo "  bun run src/suite/write-counts.ts: exit $code; $(echo "$out" | grep -E 'Wrote operation counts|error: ' | head -1)"
  echo "  tree afterwards: $(git status --porcelain | wc -l) changed files"
  git checkout -q -- .
}

echo "# Guard drills"
echo "# head: $(git rev-parse HEAD)"
echo "# bun: $(bun --version)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# tree at start: $(git status --porcelain | wc -l) changed files"

echo
echo "## 1. A stale marked count (40 typed as 39 for drive.methods in README.md and src/drive/COVERAGE.md)"
sed -i 's/40<!-- count:drive.methods -->/39<!-- count:drive.methods -->/' README.md src/drive/COVERAGE.md
echo "  lines changed by hand: $(git diff --numstat | awk '{s+=$1} END {print s}') in $(git diff --name-only | tr '\n' ' ')"
check

echo
echo "## 2. A marker that opens a line (src/docs/README.md reflowed so the marker follows a line break)"
sed -i 's/58<!-- count:docs.operations -->/58\n<!-- count:docs.operations -->/' src/docs/README.md
check

echo
echo "## 3. A key the counts do not hold (drive.tools typed as drive.tool in src/drive/README.md)"
sed -i '0,/<!-- count:drive.tools -->/s//<!-- count:drive.tool -->/' src/drive/README.md
check

echo
echo "## 4. A space between the number and its marker (README.md)"
sed -i '0,/308<!-- count:suite.operations -->/s//308 <!-- count:suite.operations -->/' README.md
check

echo
echo "# Limits: what nothing catches"
echo
echo "## 5. One marker deleted from a document that keeps others (README.md), and that number typed stale"
sed -i '0,/40<!-- count:drive.methods -->/s//39/' README.md
check

echo
echo "## 6. Counts that carry no marker, after a new operation and bun run capabilities"
probe() { # service kind
  f="src/$1/$2/registry.ts"; ident=$(grep -m1 -oP '^import \{ \K\w+' "$f")
  if grep -q "^} satisfies" "$f"; then sed -i "s/^} satisfies/  zz_probe: $ident,\n} satisfies/" "$f"
  else sed -i "s/= { $ident } satisfies/= { $ident, zz_probe: $ident } satisfies/" "$f"; fi
  bun run capabilities >/dev/null 2>&1
  echo "  bun test src/suite/counts.test.ts after regenerating: $(bun test src/suite/counts.test.ts 2>&1 | summary)"
}
echo " a new Docs method (docs.methods 57 -> 58):"
probe docs methods
grep -nE 'The other [0-9]+ methods|methods are those' src/docs/COVERAGE.md | sed 's/^/    src\/docs\/COVERAGE.md:/'
git checkout -q -- .
echo " a new Drive tool (drive.tools 13 -> 14):"
probe drive tools
grep -nE 'MCP toolset \([0-9]+ tools\)' AGENTS.md | sed 's/^/    AGENTS.md:/'
grep -nE '^## Tools: the MCP toolset' src/drive/COVERAGE.md | sed 's/^/    src\/drive\/COVERAGE.md:/'
git checkout -q -- .
echo " a new Calendar tool (calendar.tools 8 -> 9):"
probe calendar tools
grep -nE '^## Tools: the MCP toolset|^Eight of the nine tools' src/calendar/COVERAGE.md | sed 's/^/    src\/calendar\/COVERAGE.md:/'
git checkout -q -- .
echo
echo "# scratch checkout restored: $(git status --porcelain | wc -l) changed files at $(git rev-parse HEAD)"
