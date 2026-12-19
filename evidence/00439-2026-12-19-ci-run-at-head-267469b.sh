#!/usr/bin/env bash
# The pipeline's own run at the head: which commit it checked out, that the
# tree it tested is the head's tree, each step's conclusion, and the lines of
# the job log that decide. Read-only: GitHub API reads and one git fetch.
# Usage: D=<checkout of the head> RUN=<actions run id> PR=<pull request number> ./ci-run-at-head.sh
set -u
REPO=${REPO:-simiancraft/google-mcp-suite}
D=${D:?}; RUN=${RUN:?}; PR=${PR:?}
cd "$D" || exit 1
HEAD_SHA=$(git rev-parse HEAD)
L=$(mktemp)
echo "# The pipeline's run at the head"
echo "# head: $HEAD_SHA"
echo "# run: https://github.com/$REPO/actions/runs/$RUN"
echo "# fetched: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo
echo "## The run"
gh api "repos/$REPO/actions/runs/$RUN" -q '"  workflow: \(.name) (\(.path)); event: \(.event); head_sha: \(.head_sha); status: \(.status); conclusion: \(.conclusion); attempt: \(.run_attempt); created: \(.created_at)"'
echo "  head_sha equals the head: $([ "$(gh api "repos/$REPO/actions/runs/$RUN" -q .head_sha)" = "$HEAD_SHA" ] && echo yes || echo NO)"
echo
echo "## Its jobs and steps"
gh api "repos/$REPO/actions/runs/$RUN/jobs" -q '.jobs[] | "  job \(.id): \(.name): \(.conclusion)", (.steps[] | "    step \(.number): \(.name): \(.conclusion)")'
echo
echo "## What the check job checked out"
JOB=$(gh api "repos/$REPO/actions/runs/$RUN/jobs" -q '.jobs[] | select(.name | startswith("Lint")) | .id')
gh api "repos/$REPO/actions/jobs/$JOB/logs" --allow-escape-sequences > "$L"
clean() { sed -E 's/^\xEF\xBB\xBF//; s/^[0-9T:.-]+Z //; s/\x1b\[[0-9;]*m//g'; }
grep -E 'refs/remotes/pull/[0-9]+/merge$|HEAD is now at' "$L" | clean | sed 's/^/  /'
MERGE=$(grep -oE 'origin \+[0-9a-f]{40}:refs/remotes/pull' "$L" | grep -oE '[0-9a-f]{40}' | head -1)
git fetch -q origin "$MERGE" 2>/dev/null || git fetch -q origin "refs/pull/$PR/merge"
echo "  the pull request's merge commit the job tested: $MERGE"
echo "    its parents: $(git rev-parse "$MERGE^1") (the base), $(git rev-parse "$MERGE^2") (the head)"
echo "    its tree: $(git rev-parse "$MERGE^{tree}"); the head's tree: $(git rev-parse "$HEAD_SHA^{tree}")"
echo "    the tested tree is the head's tree: $([ "$(git rev-parse "$MERGE^{tree}")" = "$(git rev-parse "$HEAD_SHA^{tree}")" ] && echo yes || echo NO)"
echo
echo "## The commands the check job ran, in order, with the lines that follow each (per-test pass lines left out)"
clean < "$L" | awk '
  /^##\[group\]Run (bun|oven-sh\/setup-bun)/ { on=1; print ""; print "  $ " substr($0, 14); next }
  /^##\[group\]Run / { on=0 }
  /^Post job cleanup/ { on=0 }
  on && /^##\[(group|endgroup)\]/ { next }
  on && /^\(pass\)/ { next }
  on && /^(shell:|env:|with:|  bun-version|  no-cache|  token|  [A-Z_]+:)/ { next }
  on && NF { print "    " $0 }' | cut -c1-200
echo
echo "## The test groups for the files this branch adds or changes, as the job printed them"
clean < "$L" | awk '
  /^##\[group\]src\/(suite\/counts|lib\/capabilities)\.test\.ts:/ { on=1; print "  " substr($0, 10); next }
  on && /^##\[endgroup\]/ { on=0; next }
  on && NF { print "    " $0 }' | sed -E 's/ \[[0-9.]+ms\]$//'
echo
echo "## Failures anywhere in the job log"
echo "  lines that open with (fail): $(clean < "$L" | grep -c '^(fail)')"
echo "  ##[error] lines: $(clean < "$L" | grep -c '^##\[error\]')"
rm -f "$L"
