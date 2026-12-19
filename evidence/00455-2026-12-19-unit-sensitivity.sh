#!/usr/bin/env bash
# Runs update_event's unit tests from the head against the base's source, then against the head's
# own source. $1 is a checkout at the base commit, $2 a checkout at the head commit.
set -u
base=$1; head=$2
headsha=$(git -C "$head" rev-parse HEAD)
t=src/calendar/tools/update_event/handler.test.ts
run() { env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test "$t" 2>&1 | grep -v '^(pass)' ; echo "[exit ${PIPESTATUS[0]}]"; }
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ); bun $(bun --version)"
echo
echo "## A. base source $(git -C "$base" rev-parse HEAD) with the test file from $headsha"
cd "$base" && git checkout -q "$headsha" -- "$t" && git status --porcelain --untracked-files=no
run
git checkout -q HEAD -- "$t" && echo "# base checkout restored; tracked changes: $(git status --porcelain --untracked-files=no | wc -l)"
echo
echo "## B. head source $headsha with its own test file"
cd "$head" && echo "# tracked changes: $(git status --porcelain --untracked-files=no | wc -l)"
env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test "$t" 2>&1; echo "[exit $?]"
