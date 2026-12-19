#!/usr/bin/env bash
# Focused receipts for mark_as_read and mark_as_unread: the five Chat test files, per-file
# coverage totals read from coverage/lcov.info, and a capabilities regeneration that must
# leave the tree unchanged. Run from the root of a clean checkout after `bun install`.
# CLAUDECODE, AGENT, and REPL_ID are unset for the focused run because bun hides the
# per-test lines when one of them is set; the exit code and counts are the same either way.
set -u
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version)"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
overall=0
echo
echo "=== bun test src/chat/lib/read-state.test.ts src/chat/tools/mark_as_read src/chat/tools/mark_as_unread src/chat/operations.test.ts src/chat/service.test.ts ==="
env -u CLAUDECODE -u AGENT -u REPL_ID bun test src/chat/lib/read-state.test.ts src/chat/tools/mark_as_read src/chat/tools/mark_as_unread src/chat/operations.test.ts src/chat/service.test.ts 2>&1
code=$?; echo "--- exit $code ---"; [ $code -eq 0 ] || overall=1
echo
echo "=== bun test --coverage --coverage-reporter=lcov (summary), then per-file totals read from coverage/lcov.info ==="
bun test --coverage --coverage-reporter=lcov 2>&1 | tail -5
code=${PIPESTATUS[0]}; echo "--- exit $code ---"; [ $code -eq 0 ] || overall=1
awk -F: '
  /^SF:/ { file = $2 }
  /^FNF:/ { fnf[file] = $2; tfnf += $2 }
  /^FNH:/ { fnh[file] = $2; tfnh += $2 }
  /^LF:/ { lf[file] = $2; tlf += $2 }
  /^LH:/ { lh[file] = $2; tlh += $2 }
  END {
    n = split("src/chat/lib/read-state.ts src/chat/tools/mark_as_read/handler.ts src/chat/tools/mark_as_read/index.ts src/chat/tools/mark_as_read/schema.ts src/chat/tools/mark_as_unread/handler.ts src/chat/tools/mark_as_unread/index.ts src/chat/tools/mark_as_unread/schema.ts", want, " ")
    for (i = 1; i <= n; i++) printf "%-48s functions %d/%d  lines %d/%d\n", want[i], fnh[want[i]], fnf[want[i]], lh[want[i]], lf[want[i]]
    printf "whole suite: functions %d/%d  lines %d/%d\n", tfnh, tfnf, tlh, tlf
  }' coverage/lcov.info
echo
echo "=== bun run capabilities && git status --short ==="
bun run capabilities 2>&1
code=$?; echo "--- exit $code ---"; [ $code -eq 0 ] || overall=1
lines=$(git status --short | wc -l)
echo "git status --short lines: $lines"
[ "$lines" -eq 0 ] || overall=1
echo "=== overall exit $overall ==="
exit $overall
