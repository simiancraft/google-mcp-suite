#!/usr/bin/env bash
# The run commands of the check job in .github/workflows/ci.yml, in order, from the repository root.
# Usage: ci-steps.sh <repo root>
cd "$1" || exit 2
echo "# The run commands of the check job in .github/workflows/ci.yml, in order"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "HEAD: $(git rev-parse HEAD)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
echo "bun $(bun --version); node $(node --version)   (the workflow pins bun 1.5.0)"
overall=0
step() {
  echo
  echo "\$ $*"
  "$@" 2>&1
  code=$?
  echo "[exit $code]"
  [ $code -eq 0 ] || overall=1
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
echo "overall: $overall"
exit $overall
