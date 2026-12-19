#!/usr/bin/env bash
# Guard drills: what the test and the script do with a stale count, a marker
# that opens a line, an unknown key, a wrong key, and a deleted marker; then
# the limits: what nothing catches.
# Runs in a scratch checkout of the head; restores the tree after each case.
set -u
D=${D:?set D to a scratch checkout of the head (git worktree add --detach <dir> <sha>; bun install --frozen-lockfile; bun run build)}
# bun 1.4.5 (the version CI pins) must be first on PATH
cd "$D" || exit 1
fails() { awk '/^\(fail\)/ {t=$0; sub(/^\(fail\) /,"",t); sub(/ \[[0-9.]+ms\]$/,"",t); if (!seen[t]++) print "      " t}'; }
summary() { grep -E '^ *[0-9]+ (pass|fail)$' | tr -s ' ' | tr '\n' ';'; }
check() {
  echo "  lines changed by hand: $(git diff --numstat | awk '{s+=$1} END {print s+0}') in $(git diff --name-only | tr '\n' ' ')"
  out=$(bun test src/suite/counts.test.ts 2>&1)
  echo "  bun test src/suite/counts.test.ts: $(echo "$out" | summary)"
  echo "$out" | fails
  out=$(bun run src/suite/write-counts.ts 2>&1); code=$?
  echo "  bun run src/suite/write-counts.ts: exit $code; $(echo "$out" | grep -E 'Wrote operation counts|error: ' | head -1)"
  echo "  files still differing from the head afterwards: $(git status --porcelain | wc -l)"
  git checkout -q -- .
}

echo "# Guard drills"
echo "# head: $(git rev-parse HEAD)"
echo "# bun: $(bun --version)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# tree at start: $(git status --porcelain | wc -l) changed files"
echo "# baseline: bun test src/suite/counts.test.ts: $(bun test src/suite/counts.test.ts 2>&1 | summary)"

echo
echo "## 1. A stale marked count (40 typed as 39 for drive.methods in README.md and src/drive/COVERAGE.md)"
sed -i 's/40<!-- count:drive.methods -->/39<!-- count:drive.methods -->/' README.md src/drive/COVERAGE.md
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
echo "## 5. A wrong key whose count happens to be equal today, on a count the visible-text assertions read"
echo "##    (README.md: the linked Sheets total in the 'currently ships' sentence marked sheets.methods, as it was before e3dfaee; both keys are 82)"
sed -i 's/\[82<!-- count:sheets.operations --> operations\](.\/src\/sheets\/CAPABILITIES.md): 0/[82<!-- count:sheets.methods --> operations](.\/src\/sheets\/CAPABILITIES.md): 0/' README.md
check

echo
echo "## 6. The whole sentence put back as it read before e3dfaee (README.md line 72)"
perl -0pi -e 's/currently ships \[82<!-- count:sheets\.operations --> operations\]\(\.\/src\/sheets\/CAPABILITIES\.md\): 0<!-- count:sheets\.tools --> from the GA toolset and 82<!-- count:sheets\.methods --> from the REST reference\./currently ships [82<!-- count:sheets.methods -->](.\/src\/sheets\/CAPABILITIES.md) REST methods and zero GA tools./' README.md
check

echo
echo "## 7. A marker deleted from a count the visible-text assertions read, the number left right"
echo "##    (README.md: the Drive link in the 'REST plus MCP' bullet, [53<!-- count:drive.operations -->] typed as [53])"
sed -i 's/\[53<!-- count:drive.operations -->\](.\/src\/drive\/CAPABILITIES.md)/[53](.\/src\/drive\/CAPABILITIES.md)/' README.md
check

echo
echo "# Limits: what nothing catches"
echo
echo "## 8. A marker deleted from a count the assertions do not read, and that number typed stale"
echo "##    (README.md: '(13 plus 40<!-- count:drive.methods -->)' typed as '(13 plus 39)')"
sed -i '0,/40<!-- count:drive.methods -->/s//39/' README.md
check

echo
echo "## 9. A wrong key whose count happens to be equal today, on a count the assertions do not read"
echo "##    (src/sheets/COVERAGE.md line 9: '82<!-- count:sheets.methods --> REST methods' marked sheets.operations)"
sed -i '9s/82<!-- count:sheets.methods -->/82<!-- count:sheets.operations -->/' src/sheets/COVERAGE.md
check

echo
echo "## 10. A registry count written as a word again (src/sheets/COVERAGE.md line 9: '0<!-- count:sheets.tools --> of the GA tools' typed as 'zero GA tools')"
sed -i '9s/0<!-- count:sheets.tools --> of the GA tools/zero GA tools/' src/sheets/COVERAGE.md
check

echo
echo "# The sentences that restated a registry count by hand before this branch, after a new operation and bun run capabilities"
probe() { # service kind
  f="src/$1/$2/registry.ts"
  ident=$(grep -m1 -oP '^import \{ \K\w+' "$f" || true)
  if [ -z "$ident" ]; then
    ident=$(grep -m1 -oP '^import \{ \K\w+' "src/$1/methods/registry.ts")
    sed -i "1i import { $ident } from '../methods/$ident/index.js';" "$f"
    sed -i "s/= {} satisfies/= { zz_probe: $ident } satisfies/" "$f"
  elif grep -q "^} satisfies" "$f"; then sed -i "s/^} satisfies/  zz_probe: $ident,\n} satisfies/" "$f"
  else sed -i "s/= { $ident } satisfies/= { $ident, zz_probe: $ident } satisfies/" "$f"; fi
  bun run capabilities >/dev/null 2>&1
  echo "  bun test src/suite/counts.test.ts after regenerating: $(bun test src/suite/counts.test.ts 2>&1 | summary)"
}
show() { # file pattern: the matching text with the markers removed, as a reader sees it
  sed -E 's/<!-- count:[a-z.]+ -->//g' "$1" | grep -noE "$2" | sed "s|^|    $1:|"
}
echo
echo " a new Sheets tool (sheets.tools 0 -> 1, sheets.operations 82 -> 83):"
probe sheets tools
show README.md 'Sheets with [^)]*\) \([^)]*\)'
show README.md 'Sheets merges both registries and currently ships [^.]*\.'
show README.md '<strong>Sheets</strong> \(<a [^>]*>[^/]*</a>\)'
show README.md '^\| \*\*Sheets\*\* \| [^|]* \| \[[^]]*\]'
show ADOPTING.md 'Sheets \([^)]*\)'
show src/sheets/README.md '^[0-9]+ operations'
show src/sheets/COVERAGE.md '^It currently ships .*'
show src/sheets/COVERAGE.md '^This server ships [^.]*\.'
echo "  sentences that stated the Sheets tool registry's contents by hand at aae491e, as they read now (first-sheets-tool-sweep covers every Markdown file):"
show README.md 'REST plus MCP in one surface\.\*\* [^.]*\.'
grep -nE 'sheets/ +# the Sheets server' README.md AGENTS.md | sed 's|^|    |'
grep -noE 'Sheets merges both registries; [^.]*\.' AGENTS.md | sed 's|^|    AGENTS.md:|'
sed -E 's/<!-- count:[a-z.]+ -->//g' src/sheets/README.md | sed -n '3,4p' | sed 's|^|    src/sheets/README.md: |'
sed -E 's/<!-- count:[a-z.]+ -->//g' ADOPTING.md | sed -n '44,47p' | sed 's|^|    ADOPTING.md: |'
git checkout -q -- .
echo
echo " a new Calendar tool (calendar.tools 8 -> 9):"
probe calendar tools
show src/calendar/COVERAGE.md '^## Tools: the MCP toolset.*'
show src/calendar/COVERAGE.md '^The registry implements [^(]*'
show README.md 'This server implements \[[^]]*\]'
git checkout -q -- .
echo
echo " a new Drive tool (drive.tools 13 -> 14):"
probe drive tools
grep -noE 'drive/ +# the Drive server; .*' AGENTS.md | sed 's|^|    AGENTS.md:|'
show src/drive/COVERAGE.md '^## Tools: the MCP toolset.*'
show src/drive/COVERAGE.md '^This server exposes .*'
git checkout -q -- .
echo
echo " a new Docs method (docs.methods 57 -> 58):"
probe docs methods
show src/docs/COVERAGE.md '^## Methods: REST reference.*'
grep -nE 'Every other method sends|The other [0-9]+ methods|methods are those' src/docs/COVERAGE.md | sed 's|^|    src/docs/COVERAGE.md:|'
grep -nE 'is a union of 53 request' src/docs/COVERAGE.md | sed 's|^|    src/docs/COVERAGE.md:|'
git checkout -q -- .
echo
echo "# scratch checkout restored: $(git status --porcelain | wc -l) changed files at $(git rev-parse HEAD)"
