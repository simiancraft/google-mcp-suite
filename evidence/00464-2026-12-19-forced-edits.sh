#!/usr/bin/env bash
# For each file the change touches outside the four the issue names, put the parent
# commit's version back (one file at a time, in a scratch checkout of the head) and
# record which gate refuses it. A file no gate refuses was not forced by a gate.
# Usage: forced-edits.sh <scratch-checkout-at-head> <parent-commit>
set -u
cd "$1"; parent=$2
run() { env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test src/suite src/host src/doctor 2>&1; }
summary() { grep -E '^\(fail\)|^ *[0-9]+ (pass|fail)$' | sed -E 's/ \[[0-9.]+ms\]$//' | awk '!seen[$0]++'; }
echo "# checkout commit: $(git rev-parse HEAD)  parent: $parent  date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# gates per file: bun test src/suite src/host src/doctor; bun run typecheck"
echo
echo "## baseline (head, nothing reverted)"
run | summary
bun run typecheck >/dev/null 2>&1; echo "bun run typecheck -> exit $?"
for f in README.md ADOPTING.md server.json src/slides/README.md src/slides/COVERAGE.md src/suite/counts.ts src/host/cli.ts; do
  echo
  echo "## $f put back to its state at the parent commit"
  if git cat-file -e "$parent:$f" 2>/dev/null; then git show "$parent:$f" > "$f"; else rm "$f"; echo "(the file does not exist at the parent; removed)"; fi
  git diff --quiet && git diff --cached --quiet && [ -z "$(git status --porcelain)" ] && echo "REVERT DID NOT APPLY"
  run | summary
  bun run typecheck >/dev/null 2>&1; echo "bun run typecheck -> exit $?"
  git checkout -q -- . 
done
echo
echo "# checkout clean after run: $(git status --porcelain | wc -l) changed files"
