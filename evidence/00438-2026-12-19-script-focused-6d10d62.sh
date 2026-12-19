#!/usr/bin/env bash
# The focused tests for the paths this change touches, then the CAPABILITIES.md regeneration check.
# Usage: focused.sh <repo-dir>
set -u
cd "$1" || exit 2
tests='bun test src/chat/tools/search_conversations src/chat/lib/conversation.test.ts src/chat/lib/membership.test.ts src/chat/operations.test.ts src/chat/service.test.ts'
echo "## head: $(git rev-parse HEAD)"
echo "## bun: $(bun --version) (ci.yml pins 1.4.5)"
echo "## date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo
echo "## \$ $tests"
# Durations are stripped so the log is stable across runs. bun lists only failures when it
# detects an agent environment, so those variables are unset to list every test by name.
env -u CLAUDECODE -u AGENT $tests 2>&1 | sed -E 's/ \[[0-9.]+ms\]$//'
t=${PIPESTATUS[0]}
echo "## exit: $t"
echo
echo '## $ bun run capabilities'
bun run capabilities 2>&1
c=$?
echo "## exit: $c"
echo '## $ git diff --exit-code --stat   (tracked files, which is every CAPABILITIES.md)'
git diff --exit-code --stat
d=$?
echo "## exit: $d (0 means the regenerated files are byte-identical to the committed ones)"
echo '## $ git ls-files --others --exclude-standard -- src   (new untracked files under src)'
git ls-files --others --exclude-standard -- src
echo "## end of list"
[ "$t" -eq 0 ] && [ "$c" -eq 0 ] && [ "$d" -eq 0 ]
