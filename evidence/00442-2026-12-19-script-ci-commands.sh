#!/usr/bin/env bash
# Runs the steps of .github/workflows/ci.yml job `check`, in order, from the checkout root, and
# records each exit code. Then reports line coverage for the changed source files from the lcov
# file the test step wrote.
set -u
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version) (ci.yml pins 1.4.5)"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "tree clean before: $(git status --porcelain --untracked-files=no | wc -l) tracked changes"
overall=0
step() {
  echo
  echo "=== $* ==="
  "$@" 2>&1
  code=$?
  echo "--- exit $code: $* ---"
  [ $code -eq 0 ] || overall=1
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo
echo "=== line coverage of the changed source files (coverage/lcov.info) ==="
awk -F: '/^SF:/{f=$2} /^LF:/{lf=$2} /^LH:/{lh=$2} /^end_of_record/{ if (f ~ /calendar\/methods\/list_calendar_entries\//) print f": "lh"/"lf" lines hit" }' coverage/lcov.info
echo
echo "tree clean after: $(git status --porcelain --untracked-files=no | wc -l) tracked changes"
echo "=== overall exit $overall ==="
exit $overall
