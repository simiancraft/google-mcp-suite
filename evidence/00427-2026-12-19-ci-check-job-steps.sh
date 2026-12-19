#!/usr/bin/env bash
# Runs the steps of .github/workflows/ci.yml job `check`, in order, verbatim.
# Usage: ci-check-job-steps.sh  (from the repository root)
set -u
echo "head: $(git rev-parse HEAD)"
echo "tree: $(git status --porcelain | grep -v '^?? loop-' | wc -l) tracked or untracked changes (driver files excluded)"
echo "bun:  $(bun --version)  (ci.yml pins 1.4.5)"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
rc_all=0
step() {
  echo
  echo "===== \$ $* ====="
  "$@"
  local rc=$?
  echo "===== exit $rc: $* ====="
  [ $rc -eq 0 ] || rc_all=$rc
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo
echo "tree after: $(git status --porcelain | grep -v '^?? loop-' | grep -v '^?? coverage/' | wc -l) changes (the lcov output directory excluded)"
echo "overall exit: $rc_all"
exit $rc_all
