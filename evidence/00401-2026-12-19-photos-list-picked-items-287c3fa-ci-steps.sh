#!/usr/bin/env bash
# Runs the steps of .github/workflows/ci.yml job `check` in order, verbatim.
set -u
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version)   (ci.yml pins 1.4.5)"
echo "date: $(date -u +%FT%TZ)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
overall=0
step() {
  echo
  echo "===== \$ $*"
  "$@" 2>&1
  code=$?
  echo "===== exit $code"
  [ "$code" -eq 0 ] || overall=1
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo
echo "tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
echo "overall exit: $overall"
exit $overall
