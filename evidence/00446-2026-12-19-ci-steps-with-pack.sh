#!/usr/bin/env bash
# The steps of .github/workflows/ci.yml job `check`, in order, at the checked-out head,
# for a head whose workflow has the `bun run check:pack` step (main from 79005ef on).
# The Codecov upload step is the only step of the job left out.
# Usage: ci-steps-with-pack.sh <worktree>
cd "$1" || exit 2
echo "head: $(git rev-parse HEAD)"
echo "tree clean of tracked changes: $(git status --porcelain --untracked-files=no | wc -l) modified files"
echo "bun: $(bun --version) (ci.yml pins 1.4.5)"
echo "run steps in ci.yml job check:"
awk '/^  check:/{on=1} /^  docker:/{on=0} on && /^ +run: /{sub(/^ +run: /,"  "); print}' .github/workflows/ci.yml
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
step bun run check:pack
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo
echo "tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
echo "=== overall exit code: $overall ==="
exit $overall
