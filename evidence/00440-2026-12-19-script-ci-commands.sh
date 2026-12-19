#!/usr/bin/env bash
# Runs the steps of .github/workflows/ci.yml job `check`, in order, and records each exit code.
set -u
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version)"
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
echo "tree clean after: $(git status --porcelain --untracked-files=no | wc -l) tracked changes"
echo "=== overall exit $overall ==="
exit $overall
