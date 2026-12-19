#!/usr/bin/env bash
# The run steps of the check job in .github/workflows/ci.yml, in order, in a
# clean detached checkout of the head; then bun run capabilities.
# Usage: D=<clean checkout of the head> ./ci-check-steps.sh   (bun 1.4.5 first on PATH)
set -u
D=${D:?set D to a clean detached checkout of the head}
cd "$D" || exit 1
echo "# The run steps of the check job in .github/workflows/ci.yml at the head, in order, in a clean detached checkout of the head"
echo "# head: $(git rev-parse HEAD)"
echo "# merge base with origin/main: $(git merge-base HEAD origin/main) (origin/main when captured: $(git rev-parse origin/main))"
echo "# bun: $(bun --version) (CI pins $(grep -m1 -oP "bun-version: '\K[^']+" .github/workflows/ci.yml))"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# tree at start: $(git status --porcelain | wc -l) changed files"
echo "# run steps of the check job as the workflow lists them:"
awk '/^  check:/{on=1} /^  docker:/{on=0} on && /^        run: /{sub(/^        run: /,""); print "#   " $0}' .github/workflows/ci.yml
overall=0
step() {
  echo
  echo "\$ $*"
  "$@" 2>&1 | sed -E 's/\x1b\[[0-9;]*m//g' | grep -vE '^\(pass\)|^\s*$' 
  code=${PIPESTATUS[0]}
  echo "[exit $code]"
  [ "$code" = 0 ] || overall=1
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run check:pack
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo
echo "# after the seven steps: $(git status --porcelain | wc -l) tracked or untracked-unignored files changed"
step bun run capabilities
echo "# after bun run capabilities: $(git status --porcelain | wc -l) changed files"
echo "# overall: $([ $overall = 0 ] && echo 'every step exit 0' || echo 'A STEP FAILED')"
exit $overall
