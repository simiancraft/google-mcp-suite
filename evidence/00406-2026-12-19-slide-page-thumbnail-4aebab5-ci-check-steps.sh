#!/usr/bin/env bash
# Runs the six `run` steps of the `check` job in .github/workflows/ci.yml, in order,
# in a clean checkout of the head, and records each step's exit code and output tail.
# Usage: ci-check-steps.sh <clean checkout of the head>   (bun on PATH is the bun used)
set -u
cd "$1" || exit 2
echo "# head: $(git rev-parse HEAD); bun $(bun --version); $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# tree before: $(git status --porcelain | wc -l) uncommitted paths"
fail=0
step() {
  echo; echo "\$ $*"
  "$@" > "${TMPDIR:-/tmp}/ci-step.log" 2>&1; code=$?
  tail -n "${TAIL:-12}" "${TMPDIR:-/tmp}/ci-step.log"
  echo "[exit $code] $*"
  [ $code -eq 0 ] || fail=1
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo; echo "# tree after: $(git status --porcelain | wc -l) uncommitted paths (ignored build and coverage output excluded)"
echo "# overall: $([ $fail -eq 0 ] && echo 'every step exited 0' || echo 'A STEP FAILED')"
exit $fail
