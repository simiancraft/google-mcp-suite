#!/usr/bin/env bash
# The "Wire migration" paragraph of src/sheets/COVERAGE.md that f794e93 reworded:
# what it said, what it says, whether the numbers it still types by hand agree
# with the tables beside it and with the registries, and whether it stays true
# when the Sheets registries grow and `bun run capabilities` runs.
# Mutates the scratch checkout and restores it at the end.
# Usage: D=<scratch checkout of the head, installed and built> PREV=<sha before the reword> REWORD=<the commit that reworded it> ./wire-migration-paragraph.sh
set -u
D=${D:?set D to a scratch checkout of the head (bun install --frozen-lockfile; bun run build)}
PREV=${PREV:?set PREV to the commit before the reword}
REWORD=${REWORD:?set REWORD to the commit that reworded the paragraph}
# bun 1.4.5 (the version CI pins) must be first on PATH
cd "$D" || exit 1
DOC=src/sheets/COVERAGE.md
summary() { grep -E '^ *[0-9]+ (pass|fail)$' | tr -s ' ' | tr '\n' ';'; }
fails() { awk '/\.test\.ts:$/ {file=$0; sub(/:$/,"",file)} /^\(fail\)/ {t=$0; sub(/^\(fail\) /,"",t); sub(/ \[[0-9.]+ms\]$/,"",t); if (!seen[t]++) print "      " file " :: " t}'; }
para() { awk '/^The other three GA names are new/{on=1} on{print "    " NR ": " $0} on && /^$/{exit}' "$1"; }
live() { bun -e 'import {counts} from "./src/suite/counts.ts"; console.log(["sheets.tools","sheets.methods","sheets.operations"].map(k=>k+"="+counts[k]).join(" "))'; }

echo "# The reworded Wire migration paragraph of $DOC"
echo "# head: $(git rev-parse HEAD)"
echo "# previous: $(git rev-parse "$PREV"); rewording commit: $(git rev-parse "$REWORD")"
echo "# bun: $(bun --version)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# tree at start: $(git status --porcelain | wc -l) changed files"
echo "# live counts: $(live)"

echo
echo "## A. The paragraph, before and after"
echo "  at $PREV:"
git show "$PREV:$DOC" > /tmp/.wm-prev.$$; para /tmp/.wm-prev.$$
echo "  at the head:"
para "$DOC"
echo "  files the rewording commit ($REWORD) changes: $(git diff --name-only "$PREV" "$REWORD" | tr '\n' ' '); lines: $(git diff --numstat "$PREV" "$REWORD" | awk '{print "+"$1" -"$2}')"
git show "$REWORD:$DOC" > /tmp/.wm-reword.$$
echo "  the paragraph at the head is the one the rewording commit wrote: $(diff -q <(para /tmp/.wm-reword.$$ | sed 's/^ *[0-9]*: //') <(para "$DOC" | sed 's/^ *[0-9]*: //') >/dev/null && echo yes || echo NO)"

echo
echo "## B. The removed figures, searched in every tracked Markdown file except CHANGELOG.md"
for phrase in 'unchanged keys' 'distinct keys' 'With this baseline' '70 unchanged' '85 distinct'; do
  echo "  '$phrase': $(git ls-files '*.md' | grep -v '^CHANGELOG.md$' | xargs grep -nF "$phrase" | wc -l) hit(s) at the head; $(git grep -nF "$phrase" "$PREV" -- '*.md' ':!CHANGELOG.md' | wc -l) at the previous commit"
done

echo
echo "## C. The numbers the paragraph still types by hand, against the tables beside it and the registries"
python3 -I - "$DOC" > /tmp/.wm-names.$$ <<'PY'
import re, sys
lines = open(sys.argv[1], encoding="utf-8").read().split("\n")
def table_after(heading):
    i = next(n for n, l in enumerate(lines) if l.strip() == heading)
    rows, started = [], False
    for l in lines[i + 1:]:
        if l.startswith("|"):
            started = True; rows.append(l)
        elif started:
            break
    return [re.search(r"`([a-z_]+)`", r.split("|")[1]).group(1) for r in rows[2:]]
print("migration " + " ".join(table_after("### Wire migration")))
print("ga " + " ".join(table_after("### Annotation comparison")))
PY
MIG=$(grep '^migration ' /tmp/.wm-names.$$ | cut -d' ' -f2-); GA=$(grep '^ga ' /tmp/.wm-names.$$ | cut -d' ' -f2-)
echo "  rows of the Wire migration table (\"the six methods listed above\"): $(echo $MIG | wc -w): $MIG"
echo "  rows of the Annotation comparison table (\"the nine GA tools\"): $(echo $GA | wc -w): $GA"
echo "  GA names that are not in the migration table (\"the other three GA names\"): $(for g in $GA; do echo " $MIG " | grep -q " $g " || printf '%s ' "$g"; done)"
checks() {
  bun -e '
import { methods } from "./src/sheets/methods/registry.ts";
import { tools } from "./src/sheets/tools/registry.ts";
const [mig, ga] = process.argv.slice(1).map((s) => s.split(" "));
const m = Object.keys(methods), t = Object.keys(tools);
const hit = ga.filter((g) => m.includes(g));
console.log("  methods registry keys: " + m.length + "; tools registry keys: " + t.length);
console.log("  method keys that equal a GA tool name: " + hit.length + ": " + hit.join(" "));
console.log("  the same set as the migration table: " + (hit.length === mig.length && mig.every((x) => hit.includes(x))));
console.log("  method keys that already use a future REST name (rest_<name>): " + m.filter((k) => k.startsWith("rest_")).length);
console.log("  arithmetic the old sentence typed by hand, from the registry now: methods that keep their name = " + (m.length - hit.length) + " (the old text said 70); keys after the migration = " + (m.length + ga.length) + " (the old text said 85)");
' "$MIG" "$GA"
}
checks

drill() { # $1 = label, $2 = tools|methods
  f="src/sheets/$2/registry.ts"
  ident=$(grep -m1 -oP '^import \{ \K\w+' "$f" || true)
  if [ -z "$ident" ]; then
    ident=$(grep -m1 -oP '^import \{ \K\w+' src/sheets/methods/registry.ts)
    sed -i "1i import { $ident } from '../methods/$ident/index.js';" "$f"
    sed -i "s/= {} satisfies/= { zz_probe: $ident } satisfies/" "$f"
  elif grep -q "^} satisfies" "$f"; then sed -i "s/^} satisfies/  zz_probe: $ident,\n} satisfies/" "$f"
  else sed -i "s/= { $ident } satisfies/= { $ident, zz_probe: $ident } satisfies/" "$f"; fi
  echo "  registry diff: $(git diff -U0 -- "$f" | grep -E '^[+-][^+-]' | tr '\n' ' ')"
  cap=$(bun run capabilities 2>&1); code=$?
  echo "  bun run capabilities: exit $code; $(echo "$cap" | grep 'Wrote operation counts')"
  echo "  live counts: $(live)"
  echo "  files changed besides the registry: $(git status --porcelain | grep -v "$f" | awk '{print $2}' | tr '\n' ' ')"
  echo "  every changed line of $DOC (git diff -U0):"
  git diff -U0 -- "$DOC" | grep -E '^(@@|[-+][^-+])' | cut -c1-230 | sed 's/^/    /'
  echo "  changed lines of $DOC not explained by a marked count: $(git diff -U0 -- "$DOC" | grep -E '^[-+][^-+]' | sed -E 's/[0-9]+(<!-- count:[a-z.]+ -->)/N\1/g' | sed -E 's/^[-+]//' | sort | uniq -u | wc -l)"
  echo "  the paragraph after regenerating:"
  para "$DOC"
  echo "  the paragraph differs from the head: $(diff -q <(para "$DOC") <(git show HEAD:$DOC | awk '/^The other three GA names are new/{on=1} on{print "    " NR ": " $0} on && /^$/{exit}') >/dev/null && echo no || echo YES)"
  checks
  out=$(bun test src/suite/counts.test.ts 2>&1); echo "  bun test src/suite/counts.test.ts, no hand edit: $(echo "$out" | summary)"
  out=$(bun test 2>&1); echo "  bun test (whole suite), no hand edit: $(echo "$out" | summary)"
  echo "$out" | fails
  git checkout -q -- .
  echo "  restored: $(git status --porcelain | wc -l) changed files"
}

echo
echo "## D. One more Sheets method (the drill the last review ran), then bun run capabilities"
drill "method" methods

echo
echo "## E. The first Sheets tool, then bun run capabilities"
drill "tool" tools

rm -f /tmp/.wm-prev.$$ /tmp/.wm-names.$$ /tmp/.wm-reword.$$
echo
echo "# scratch checkout restored: $(git status --porcelain | wc -l) changed files at $(git rev-parse HEAD)"
