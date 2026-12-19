#!/usr/bin/env bash
# The steps of .github/workflows/ci.yml job `check`, in order, at the checked-out head.
# Usage: ci-steps.sh <worktree>
cd "$1" || exit 2
echo "head: $(git rev-parse HEAD)"
echo "tree clean of tracked changes: $(git status --porcelain --untracked-files=no | wc -l) modified files"
echo "bun: $(bun --version) (ci.yml pins 1.4.5)"
overall=0
step() {
  echo
  echo "=== $* ==="
  "$@" 2>&1
  code=$?
  echo "--- exit code: $code ($*)"
  [ "$code" -eq 0 ] || overall=$code
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo
echo "=== overall exit code: $overall ==="
exit $overall
