#!/usr/bin/env bash
# The steps of the `check` job in .github/workflows/ci.yml, in its order, each with its exit code.
set -u
echo "head: $(git rev-parse HEAD)"
echo "tree clean before: $(git status --porcelain --untracked-files=no | wc -l) tracked changes"
echo "bun: $(bun --version) (CI pins 1.4.5)"
overall=0
step() {
  echo
  echo "===== \$ $*"
  "$@"
  code=$?
  echo "===== exit $code: $*"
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
echo "overall exit: $overall"
exit $overall
