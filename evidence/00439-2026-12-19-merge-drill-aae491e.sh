#!/usr/bin/env bash
# Two-branch merge drill: two commits that each add one operation, merged.
# Scenario 1: different services (Gmail method, Drive method).
# Scenario 2: the same registry (two Drive methods).
# Runs in a scratch checkout on detached commits that are never pushed.
set -u
D=${D:?set D to a scratch checkout of the head (git worktree add --detach <dir> <sha>; bun install --frozen-lockfile; bun run build)}
P=${P:-$(mktemp -d)}
HEAD_SHA=${HEAD_SHA:?set HEAD_SHA to the full SHA of the head}
# bun 1.4.5 (the version CI pins) must be first on PATH
cd "$D" || exit 1
G="git -c user.name=drill -c user.email=drill@example.invalid -c commit.gpgsign=false"
DOCS="README.md ADOPTING.md src/gmail/README.md src/gmail/COVERAGE.md src/calendar/README.md src/calendar/COVERAGE.md src/drive/README.md src/drive/COVERAGE.md src/docs/README.md src/docs/COVERAGE.md src/sheets/README.md src/sheets/COVERAGE.md"

fails() { awk '/\.test\.ts:$/ {file=$0; sub(/:$/,"",file)} /^\(fail\)/ {t=$0; sub(/^\(fail\) /,"",t); sub(/ \[[0-9.]+ms\]$/,"",t); if (!seen[t]++) print "      " file " :: " t}'; }
summary() { grep -E '^ *[0-9]+ (pass|fail)$' | tr -s ' ' | tr '\n' ';'; }
dochash() { cat $DOCS src/*/CAPABILITIES.md | sha256sum | cut -c1-16; }
live() { bun -e 'import {counts} from "./src/suite/counts.ts"; console.log(["gmail.operations","drive.methods","drive.operations","suite.operations"].map(k=>k+"="+counts[k]).join(" "))'; }
marked() { # the marked counts as the documents state them, for the same keys
  for k in gmail.operations drive.methods drive.operations suite.operations; do
    printf '%s=%s ' "$k" "$(cat $DOCS | grep -oE "[0-9]+<!-- count:$k -->" | sed -E 's/<.*//' | sort -u | tr '\n' ',' | sed 's/,$//')"
  done; echo
}

# side <service> <aliased-op> <new-key> <start|end>: one commit that adds a method the way a contributor would
side() {
  $G checkout -q --detach $HEAD_SHA
  f="src/$1/methods/registry.ts"; t="src/$1/operations.test.ts"
  if [ "$4" = end ]; then sed -i "s/^} satisfies/  $3: $2,\n} satisfies/" "$f"
  else sed -i "s/^export const methods = {/export const methods = {\n  $3: $2,/" "$f"; fi
  bun run capabilities >/dev/null 2>&1
  perl -0pi -e 's/(counts: \{[^}]*methods: )(\d+)/$1.($2+1)/e' "$t"
  sed -i "s/^\( *\)'$2',/\1'$2',\n\1'$3',/" "$t"
  out=$(bun test 2>&1)
  $G commit -q --no-verify -am "drill: add $1 method $3" >/dev/null
  sha=$(git rev-parse HEAD)
  echo "  commit $sha adds $1 method $3 (alias of $2): $(git show --stat --format= HEAD | tail -1 | sed 's/^ *//')" >> "$P/.side.txt"
  echo "    files: $(git show --name-only --format= HEAD | tr '\n' ' ')" >> "$P/.side.txt"
  echo "    bun test at this commit: $(echo "$out" | summary)" >> "$P/.side.txt"
  echo "$sha"
}

resolve() { # $1 = ours|theirs, $2 = A, $3 = B
  $G checkout -q --detach "$2"
  $G merge --no-commit --no-ff "$3" >/dev/null 2>&1; code=$?
  conflicted=$(git diff --name-only --diff-filter=U | tr '\n' ' ')
  echo "  git merge: exit $code; conflicted files: ${conflicted:-none}"
  for c in $conflicted; do echo "    $c: $(grep -c '^<<<<<<<' "$c") conflict hunk(s)"; done
  if [ -n "$conflicted" ]; then
    git checkout -q --"$1" -- $conflicted
    echo "  resolution: took the '$1' side of every conflicted file whole, with no hand editing"
  fi
  echo "  counts the documents state now:  $(marked)"
  echo "  counts the registries hold:      $(live)"
  out=$(bun test src/suite/counts.test.ts 2>&1)
  echo "  bun test src/suite/counts.test.ts before regenerating: $(echo "$out" | summary)"
  echo "$out" | fails
  cap=$(bun run capabilities 2>&1); echo "  bun run capabilities: exit $?; $(echo "$cap" | grep 'Wrote operation counts')"
  echo "  counts the documents state now:  $(marked)"
  git add -A
  echo "  unmerged files left: $(git diff --name-only --diff-filter=U | wc -l); conflict markers left in tracked files: $(git grep -lE '^(<<<<<<<|>>>>>>>) ' -- . | wc -l)"
  out=$(bun test 2>&1)
  echo "  bun test (whole suite): $(echo "$out" | summary)"
  echo "$out" | fails
  LAST_OUT="$out"
  echo "  sha256 (first 16) of the 12 documents and every CAPABILITIES.md: $(dochash)"
}

echo "# Two-branch merge drill"
echo "# head: $HEAD_SHA"
echo "# bun: $(bun --version)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# each side: registry key added, bun run capabilities, then the hand edit in the service's operations.test.ts (pinned count +1 and the new name in the pinned hint set)"
echo
echo "## Scenario 1: one side adds a Gmail method, the other a Drive method"
: > "$P/.side.txt"; A=$(side gmail add_smime_info zz_probe_a end); cat "$P/.side.txt"
: > "$P/.side.txt"; B=$(side drive copy_file_with_comments zz_probe_b end); cat "$P/.side.txt"
echo
echo " 1a. merge B into A, take A's side of each conflict"
resolve ours "$A" "$B"; h1=$(dochash); $G reset -q --hard
echo
echo " 1b. merge B into A, take B's side of each conflict"
resolve theirs "$A" "$B"; h2=$(dochash); $G reset -q --hard
echo
echo " result: the two resolutions produce $([ "$h1" = "$h2" ] && echo identical || echo DIFFERENT) documents ($h1, $h2)"

echo
echo "## Scenario 2: both sides add a Drive method (different keys, different lines of the same registry)"
: > "$P/.side.txt"; A=$(side drive copy_file_with_comments zz_probe_a end); cat "$P/.side.txt"
: > "$P/.side.txt"; B=$(side drive get_about zz_probe_b start); cat "$P/.side.txt"
echo
echo " 2. merge B into A"
resolve ours "$A" "$B"
echo "  pinned count in src/drive/operations.test.ts after the merge: $(grep -o 'counts: {[^}]*}' src/drive/operations.test.ts)"
perl -0pi -e 's/(counts: \{[^}]*methods: )(\d+)/$1.($2+1)/e' src/drive/operations.test.ts
out=$(bun test 2>&1)
echo "  after the one hand edit ($(grep -o 'counts: {[^}]*}' src/drive/operations.test.ts)): bun test (whole suite): $(echo "$out" | summary)"
echo "$out" | fails
$G reset -q --hard
$G checkout -q --detach $HEAD_SHA
echo
echo "# scratch checkout restored to $(git rev-parse HEAD); $(git status --porcelain | wc -l) changed files"
