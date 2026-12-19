#!/usr/bin/env bash
# The head merged locally with a later main, then the steps of that main's
# .github/workflows/ci.yml job `check`, in order. The merge commit is local and never pushed.
# Usage: ci-steps-merged-with-main.sh <installed checkout, detached at the head> <main sha>
cd "$1" || exit 2
head=$(git rev-parse HEAD)
echo "head: $head"
echo "main: $2"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
git -c user.name=proof -c user.email=proof@example.com merge --no-edit "$2" 2>&1 | tail -1
echo "merge parents: $(git rev-parse HEAD^1) $(git rev-parse HEAD^2)"
echo "conflicts: $(git diff --name-only --diff-filter=U | wc -l)"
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
step bun run check:pack
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo
echo "=== overall exit code: $overall ==="
git checkout --quiet --detach "$head"
echo "restored to: $(git rev-parse HEAD)"
exit $overall
