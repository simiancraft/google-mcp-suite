#!/usr/bin/env bash
# Runs each step of .github/workflows/ci.yml job "check" in the pipeline's own form, then two focused runs.
# Usage: ci-steps.sh <worktree>
cd "$1" || exit 2
echo '# The CI check job'"'"'s steps (.github/workflows/ci.yml, job "check"), each in the pipeline'"'"'s own form'
echo '# CI pins bun 1.4.5; this run used the bun below.'
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version); node: $(node --version)"
echo "tree before: $(git status --porcelain --untracked-files=no | wc -l) tracked files modified"
overall=0
step() {
  echo
  echo "\$ $*"
  "$@" 2>&1 | sed -e "s#$HOME#~#g"
  local code=${PIPESTATUS[0]}
  echo "[exit $code]"
  [ "$code" -eq 0 ] || overall=1
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo
echo '# Focused, in addition to the steps above'
step bun test src/drive
step bun run capabilities
echo
echo "\$ git status --porcelain --untracked-files=no   (tracked files changed by the steps above, including the regenerated CAPABILITIES.md files)"
git status --porcelain --untracked-files=no
echo "[$(git status --porcelain --untracked-files=no | wc -l) lines]"
echo
echo "# Result: $([ $overall -eq 0 ] && echo 'every step exited 0' || echo 'A STEP FAILED')"
exit $overall
