#!/usr/bin/env bash
# Runs the step commands of job `check` in .github/workflows/ci.yml, in order,
# in the current checkout, and prints each command, its output, and its exit code.
# Usage: bash ci-steps.sh   (from the repository root of a clean checkout; bun on PATH)
set -u
echo "# commit: $(git rev-parse HEAD)"
echo "# tree clean before: $(git status --porcelain | wc -l) entries"
echo "# bun: $(bun --version)   date (UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo
overall=0
step() {
  echo "\$ $*"
  "$@" 2>&1
  local code=$?
  echo "[exit $code]"
  echo
  [ "$code" -eq 0 ] || overall=1
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo "# all six steps exit 0: $([ $overall -eq 0 ] && echo yes || echo NO)"
exit $overall
