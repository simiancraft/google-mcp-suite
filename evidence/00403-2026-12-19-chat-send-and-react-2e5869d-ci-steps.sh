#!/usr/bin/env bash
# Runs the steps of .github/workflows/ci.yml job `check`, in order, and records each exit code;
# then runs the repository's own pre-PR gate, `bun run check`, as a last step.
# Usage: bash ci-steps.sh <out.log>   (from the root of a clean checkout)
set -u
out=$1
{
  echo "# CI job 'check' steps (.github/workflows/ci.yml), then 'bun run check', run locally"
  echo "head: $(git rev-parse HEAD)"
  echo "tree clean before run (tracked files): $(git status --porcelain --untracked-files=no | wc -l) modified"
  echo "bun: $(bun --version) (the workflow pins 1.4.5)"
  echo "date (UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo
} > "$out"
overall=0
step() {
  echo "================================================================" >> "$out"
  echo "\$ $*" >> "$out"
  NO_COLOR=1 "$@" >> "$out" 2>&1
  code=$?
  echo "exit code: $code" >> "$out"
  echo >> "$out"
  echo "$code  $*"
  [ $code -ne 0 ] && overall=1
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
step bun run check
{
  echo "================================================================"
  echo "tracked files modified after run: $(git status --porcelain --untracked-files=no | wc -l)"
  echo "overall: $overall"
} >> "$out"
exit $overall
