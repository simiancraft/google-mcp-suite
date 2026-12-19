#!/usr/bin/env bash
# Runs the steps of .github/workflows/ci.yml job `check`, in order, verbatim,
# in the checkout it is started from. The Codecov upload step is not run.
set -u
echo "head: $(git rev-parse HEAD)"
echo "tree clean before: $(git status --porcelain --untracked-files=no | wc -l) tracked changes"
echo "bun: $(bun --version)  (ci.yml pins 1.4.5)"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
fail=0
step() {
  echo
  echo "===== \$ $* ====="
  "$@" 2>&1
  code=$?
  echo "===== exit $code: $* ====="
  [ $code -eq 0 ] || fail=1
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run check:pack
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo
echo "tree clean after: $(git status --porcelain --untracked-files=no | wc -l) tracked changes"
echo "overall: $fail"
exit $fail
