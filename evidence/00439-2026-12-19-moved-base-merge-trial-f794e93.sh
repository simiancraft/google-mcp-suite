#!/usr/bin/env bash
# Trial merge of the moved base into the head, in a scratch checkout, never
# committed and never pushed. The base gained a Drive method after the head
# was cut, so its count lines collide with this branch's marked count lines.
# Measures: which hunks conflict; what taking this branch's side of every
# conflicting hunk and running `bun run capabilities` gives; what taking the
# base's side gives. Restores the checkout at the end.
# Usage: D=<scratch checkout of the head, installed and built> HEAD_SHA=<head> BASE_NOW=<the moved base> ./moved-base-merge-trial.sh
set -u
D=${D:?}; HEAD_SHA=${HEAD_SHA:?}; BASE_NOW=${BASE_NOW:?}
# bun 1.4.5 (the version CI pins) must be first on PATH
cd "$D" || exit 1
G="git -c user.name=drill -c user.email=drill@example.invalid -c commit.gpgsign=false"
DOCS="README.md ADOPTING.md src/gmail/README.md src/gmail/COVERAGE.md src/calendar/README.md src/calendar/COVERAGE.md src/drive/README.md src/drive/COVERAGE.md src/docs/README.md src/docs/COVERAGE.md src/sheets/README.md src/sheets/COVERAGE.md"
summary() { grep -E '^ *[0-9]+ (pass|fail)$' | tr -s ' ' | tr '\n' ';'; }
fails() { awk '/\.test\.ts:$/ {file=$0; sub(/:$/,"",file)} /^\(fail\)/ {t=$0; sub(/^\(fail\) /,"",t); sub(/ \[[0-9.]+ms\]$/,"",t); if (!seen[t]++) print "      " file " :: " t}'; }
live() { bun -e 'import {counts} from "./src/suite/counts.ts"; console.log(["drive.tools","drive.methods","drive.operations","suite.operations"].map(k=>k+"="+counts[k]).join(" "))'; }
marked() {
  for k in drive.tools drive.methods drive.operations suite.operations; do
    printf '%s=%s ' "$k" "$(cat $DOCS | grep -oE "[0-9]+<!-- count:$k -->" | sed -E 's/<.*//' | sort -u | tr '\n' ',' | sed 's/,$//')"
  done; echo
}
strip() { sed -E 's/<!-- count:[a-z.]+ -->//g'; }
after() { # what the merged tree does, before and after the command
  echo "  markers in the 12 documents: $(cat $DOCS | grep -oE '<!-- count:[a-z.]+ -->' | wc -l) (the head has $(for d in $DOCS; do git show $HEAD_SHA:$d; done | grep -oE '<!-- count:[a-z.]+ -->' | wc -l))"
  echo "  counts the documents mark now:   $(marked)"
  echo "  counts the registries hold:      $(live)"
  out=$(bun test src/suite/counts.test.ts 2>&1); echo "  bun test src/suite/counts.test.ts before the command: $(echo "$out" | summary)"
  echo "$out" | fails
  cap=$(bun run capabilities 2>&1); echo "  bun run capabilities: exit $?; $(echo "$cap" | grep -E 'Wrote operation counts|error: ' | head -1)"
  echo "  counts the documents mark now:   $(marked)"
  out=$(bun test src/suite/counts.test.ts 2>&1); echo "  bun test src/suite/counts.test.ts after the command: $(echo "$out" | summary)"
  echo "$out" | fails
}

echo "# Trial merge of the moved base into the head (scratch checkout; nothing committed, nothing pushed)"
echo "# head: $HEAD_SHA"
echo "# base when the head was cut (merge base): $(git merge-base $HEAD_SHA $BASE_NOW)"
echo "# base now: $BASE_NOW"
echo "# bun: $(bun --version)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# tree at start: $(git status --porcelain | wc -l) changed files at $(git rev-parse HEAD)"
echo "# what the base gained: $(git log --oneline $(git merge-base $HEAD_SHA $BASE_NOW)..$BASE_NOW | wc -l) commits; first-parent subjects:"
git log --first-parent --format='#   %h %s' $(git merge-base $HEAD_SHA $BASE_NOW)..$BASE_NOW
echo "# files the base changed that this branch also changed: $(LC_ALL=C comm -12 <(git diff --name-only $(git merge-base $HEAD_SHA $BASE_NOW) $BASE_NOW | LC_ALL=C sort) <(git diff --name-only $(git merge-base $HEAD_SHA $BASE_NOW) $HEAD_SHA | LC_ALL=C sort) | tr '\n' ' ')"

echo
echo "## 1. A plain merge"
$G merge --no-commit --no-ff $BASE_NOW >/dev/null 2>&1; echo "  git merge: exit $?"
for c in $(git diff --name-only --diff-filter=U); do
  echo "  $c: $(grep -c '^<<<<<<<' "$c") conflict hunk(s)"
  python3 -I - "$c" <<'PY'
import re, sys
text = open(sys.argv[1], encoding="utf-8").read()
MARK = re.compile(r"<!-- count:[a-z.]+ -->")
for n, m in enumerate(re.finditer(r"^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n", text, re.S | re.M), 1):
    ours, theirs = m.group(1), m.group(2)
    norm = lambda s: re.sub(r"\d+", "N", MARK.sub("", s))
    same = norm(ours) == norm(theirs)
    print(f"    hunk {n}: {ours.count(chr(10))} line(s) on this branch, {theirs.count(chr(10))} on the base; markers on this branch's side: {len(MARK.findall(ours))}; the two sides differ only in numbers and markers: {'yes' if same else 'NO'}")
PY
done
git merge --abort
echo "  aborted: $(git status --porcelain | wc -l) changed files"

echo
echo "## 2. Taking this branch's side of every conflicting hunk (git merge -X ours), no hand edit"
$G merge --no-commit --no-ff -X ours $BASE_NOW >/dev/null 2>&1; echo "  git merge -X ours: exit $?; unmerged files: $(git diff --name-only --diff-filter=U | wc -l)"
after
echo "  lines of the base's four conflicted documents that the result does not hold (markers stripped, numbers as N; after the command),"
echo "  each tagged by whether the base added the line after the merge base (so the merge dropped the base's own edit) or the line predates it (so this branch reworded it on purpose):"
MB=$(git merge-base $HEAD_SHA $BASE_NOW)
for d in README.md ADOPTING.md src/drive/README.md src/drive/COVERAGE.md; do
  diff <(git show $BASE_NOW:$d | sed -E 's/[0-9]+/N/g') <(strip < $d | sed -E 's/[0-9]+/N/g') | grep '^<' | sed 's/^< //' | while IFS= read -r line; do
    if git show $MB:$d | sed -E 's/[0-9]+/N/g' | grep -qxF -- "$line"; then tag="reworded by this branch"; else tag="ADDED BY THE BASE, DROPPED"; fi
    printf '    %s [%s]: %s\n' "$d" "$tag" "$(printf '%s' "$line" | cut -c1-150)"
  done
done
echo "  the seven run steps of the CI check job on this merged tree:"
for step in "bun install --frozen-lockfile" "bun run lint" "bun run build" "bun run check:pack" "bun run typecheck" "bun test --coverage --coverage-reporter=lcov" "bun run check:knip"; do
  out=$($step 2>&1); code=$?
  echo "    $step: exit $code$(echo "$out" | grep -qE '^ *[0-9]+ pass$' && echo "; $(echo "$out" | summary)")"
  [ $code = 0 ] || echo "$out" | fails
done
echo "  files changed against the head by the merge and the command: $(git status --porcelain | wc -l)"
git merge --abort 2>/dev/null || $G reset -q --hard $HEAD_SHA
git checkout -q -- . ; git clean -qfd -- src >/dev/null 2>&1
echo "  restored: $(git status --porcelain | wc -l) changed files at $(git rev-parse HEAD)"

echo
echo "## 3. Taking the base's side of every conflicting hunk (git merge -X theirs), no hand edit"
$G merge --no-commit --no-ff -X theirs $BASE_NOW >/dev/null 2>&1; echo "  git merge -X theirs: exit $?; unmerged files: $(git diff --name-only --diff-filter=U | wc -l)"
after
echo "  reworded sentences of this branch that the base's side put back (fixed phrases, in the four documents):"
for phrase in 'Gmail, Calendar, Drive, and Docs combine' 'REST only' 'Sheets uses REST methods throughout'; do
  echo "    '$phrase': $(grep -nF "$phrase" README.md ADOPTING.md src/drive/README.md src/drive/COVERAGE.md | cut -d: -f1,2 | tr '\n' ' ')"
done
out=$(bun test 2>&1); echo "  bun test (whole suite) after the command: $(echo "$out" | summary)"
echo "$out" | fails
git merge --abort 2>/dev/null || $G reset -q --hard $HEAD_SHA
git checkout -q -- . ; git clean -qfd -- src >/dev/null 2>&1
bun install --frozen-lockfile >/dev/null 2>&1; bun run build >/dev/null 2>&1
echo "  restored: $(git status --porcelain | wc -l) changed files at $(git rev-parse HEAD)"
