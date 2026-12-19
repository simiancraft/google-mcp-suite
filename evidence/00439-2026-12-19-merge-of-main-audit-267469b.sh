#!/usr/bin/env bash
# Audit of the merges of main that the head carries on top of the last commit
# authored on this branch. Main added three Drive methods by hand-editing the
# same count lines this branch marks, so the merges conflicted in prose. This
# measures what the merged head holds: main's tree outside the branch's files,
# the branch's files where main did not touch them, and, in the files both
# changed, every line either side added, plus every line only the merge wrote.
# Read-only apart from `bun run capabilities`, which must change nothing.
# Usage: D=<checkout of the head, installed> BEFORE=<branch tip before the merges> MAIN=<origin/main> ./merge-of-main-audit.sh
set -u
D=${D:?}; BEFORE=${BEFORE:?}; MAIN=${MAIN:?}
cd "$D" || exit 1
HEAD_SHA=$(git rev-parse HEAD)
OLD=$(git merge-base "$BEFORE" "$MAIN")
DOCS="README.md ADOPTING.md src/gmail/README.md src/gmail/COVERAGE.md src/calendar/README.md src/calendar/COVERAGE.md src/drive/README.md src/drive/COVERAGE.md src/docs/README.md src/docs/COVERAGE.md src/sheets/README.md src/sheets/COVERAGE.md"

echo "# Audit of the merges of main carried by the head"
echo "# head: $HEAD_SHA"
echo "# branch tip before the merges (BEFORE): $(git rev-parse "$BEFORE")"
echo "# main (MAIN): $(git rev-parse "$MAIN"); origin/main now: $(git rev-parse origin/main)"
echo "# merge base of BEFORE and MAIN (OLD): $OLD"
echo "# bun: $(bun --version); git: $(git --version | awk '{print $3}')"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# tree at start: $(git status --porcelain | wc -l) changed files"

echo
echo "## A. What sits between BEFORE and the head"
echo "  MAIN is an ancestor of the head: $(git merge-base --is-ancestor "$MAIN" HEAD && echo yes || echo NO)"
echo "  BEFORE is an ancestor of the head: $(git merge-base --is-ancestor "$BEFORE" HEAD && echo yes || echo NO)"
echo "  first-parent commits BEFORE..head: $(git rev-list --first-parent --count "$BEFORE"..HEAD); of those, not merges: $(git rev-list --first-parent --no-merges --count "$BEFORE"..HEAD)"
for m in $(git rev-list --first-parent --reverse "$BEFORE"..HEAD); do
  p1=$(git rev-parse "$m^1"); p2=$(git rev-parse "$m^2")
  echo "  merge $m"
  echo "    parents: $p1 (this branch), $p2 (main: $(git log -1 --format=%s "$p2" | cut -c1-70))"
  # Redo the merge in memory to learn which files conflicted; writes objects only, touches no ref and no tree.
  out=$(git merge-tree --write-tree --name-only --no-messages "$p1" "$p2"); code=$?
  conflicted=$(echo "$out" | tail -n +2 | grep -v '^$' | tr '\n' ' ')
  echo "    redone in memory (git merge-tree): exit $code; conflicted files: ${conflicted:-none}"
  echo "    files where the committed merge differs from both parents: $(git diff-tree --cc --name-only --format= "$m" | tr '\n' ' ')"
done

echo
echo "## B. Outside the files this branch changes, the head is main"
git diff --name-only "$OLD" "$BEFORE" | LC_ALL=C sort > /tmp/.ma-branch.$$
git diff --name-only "$MAIN" HEAD | LC_ALL=C sort > /tmp/.ma-head.$$
git diff --name-only "$OLD" "$MAIN" | LC_ALL=C sort > /tmp/.ma-main.$$
echo "  files this branch changed before the merges (OLD..BEFORE): $(wc -l < /tmp/.ma-branch.$$)"
echo "  files main changed meanwhile (OLD..MAIN): $(wc -l < /tmp/.ma-main.$$)"
echo "  files that differ between MAIN and the head: $(wc -l < /tmp/.ma-head.$$)"
echo "  of those, files this branch did not change before the merges: $(LC_ALL=C comm -13 /tmp/.ma-branch.$$ /tmp/.ma-head.$$ | wc -l) $(LC_ALL=C comm -13 /tmp/.ma-branch.$$ /tmp/.ma-head.$$ | tr '\n' ' ')"
LC_ALL=C comm -12 /tmp/.ma-branch.$$ /tmp/.ma-main.$$ > /tmp/.ma-both.$$
echo "  files both sides changed: $(wc -l < /tmp/.ma-both.$$): $(tr '\n' ' ' < /tmp/.ma-both.$$)"
echo "  files only this branch changed, and whether the head holds them byte for byte as BEFORE did:"
LC_ALL=C comm -23 /tmp/.ma-branch.$$ /tmp/.ma-main.$$ | while read -r f; do
  printf '    %-30s %s\n' "$f" "$([ "$(git rev-parse "$BEFORE:$f")" = "$(git rev-parse "HEAD:$f")" ] && echo identical || echo DIFFERS)"
done

echo
echo "## C. The files both sides changed, line by line"
echo "  Lines are compared with count markers removed and every run of digits written as N, so a count that"
echo "  only changed its number, or only gained a marker, compares equal."
for f in $(cat /tmp/.ma-both.$$); do
  echo
  echo "### $f"
  python3 -I - "$f" "$OLD" "$BEFORE" "$MAIN" <<'PY'
import re, subprocess, sys
f, old, before, main = sys.argv[1:5]
MARK = re.compile(r"<!-- count:[a-z.]+ -->")
def show(rev):
    return subprocess.run(["git", "show", f"{rev}:{f}"], capture_output=True, text=True, check=True).stdout.split("\n")
norm = lambda l: re.sub(r"\d+", "N", MARK.sub("", l)).strip()
O, B, M, H = (show(r) for r in (old, before, main, "HEAD"))
nO, nB, nM, nH = ({norm(l) for l in x} for x in (O, B, M, H))
def report(title, lines):
    print(f"  {title}: {len(lines)}")
    for l in lines:
        print("    | " + l[:300] + (" ..." if len(l) > 300 else ""))
main_added = [l for l in M if norm(l) and norm(l) not in nO]
print(f"  lines main added or edited (in MAIN, not in OLD): {len(main_added)}; of those the head holds: {sum(norm(l) in nH for l in main_added)}")
report("  lines main added or edited that the head does NOT hold", [l for l in main_added if norm(l) not in nH])
branch_added = [l for l in B if norm(l) and norm(l) not in nO]
print(f"  lines this branch added or edited (in BEFORE, not in OLD): {len(branch_added)}; of those the head holds: {sum(norm(l) in nH for l in branch_added)}")
report("  lines this branch added or edited that the head does NOT hold", [l for l in branch_added if norm(l) not in nH])
report("lines of the head that neither BEFORE nor MAIN holds (written in the merge)", [l for l in H if norm(l) and norm(l) not in nB and norm(l) not in nM])
marks = lambda x: sum(len(MARK.findall(l)) for l in x)
print(f"  count markers: BEFORE {marks(B)}, MAIN {marks(M)}, head {marks(H)}")
PY
done

echo
echo "## D. The numbers in the merged documents against the registries"
echo "  live counts: $(bun -e 'import {counts} from "./src/suite/counts.ts"; console.log(Object.entries(counts).map(([k,v])=>k+"="+v).join(" "))')"
echo "  live counts at BEFORE that differ: $(git diff --stat "$BEFORE" HEAD -- 'src/*/tools/registry.ts' 'src/*/methods/registry.ts' | tail -1 | sed 's/^ *//')"
git diff -U0 "$BEFORE" HEAD -- 'src/*/tools/registry.ts' 'src/*/methods/registry.ts' | grep -E '^\+  [a-z_]+,' | sed 's/^/    registry key added by main: /'
echo "  marked counts in the 12 documents, by key and value (occurrences):"
cat $DOCS | grep -oE '[0-9]+<!-- count:[a-z.]+ -->' | sed -E 's/([0-9]+)<!-- count:([a-z.]+) -->/\2=\1/' | sort | uniq -c | awk '{printf "    %s (x%d)\n", $2, $1}'
echo "  markers in the 12 documents: head $(cat $DOCS | grep -oE '<!-- count:[a-z.]+ -->' | wc -l); BEFORE $(for d in $DOCS; do git show "$BEFORE:$d"; done | grep -oE '<!-- count:[a-z.]+ -->' | wc -l)"
cap=$(bun run capabilities 2>&1); code=$?
echo "  bun run capabilities: exit $code; $(echo "$cap" | grep 'Wrote operation counts')"
echo "  tree after the command: $(git status --porcelain | wc -l) changed files"
out=$(bun test src/suite/counts.test.ts 2>&1)
echo "  bun test src/suite/counts.test.ts: $(echo "$out" | grep -E '^ *[0-9]+ (pass|fail)$' | tr -s ' ' | tr '\n' ';')"
echo "  pinned counts in src/drive/operations.test.ts: $(grep -o 'counts: {[^}]*}' src/drive/operations.test.ts) (the hand edit main made with its methods)"
rm -f /tmp/.ma-branch.$$ /tmp/.ma-head.$$ /tmp/.ma-main.$$ /tmp/.ma-both.$$
