#!/usr/bin/env bash
# Runs the steps of .github/workflows/ci.yml job `check`, in order, and records each exit code.
set -u
out=$1
{
  echo "# CI job 'check' steps (.github/workflows/ci.yml), run locally"
  echo "head: $(git rev-parse HEAD)"
  echo "branch: $(git rev-parse --abbrev-ref HEAD)"
  echo "tree clean before run (tracked files): $(git status --porcelain --untracked-files=no | wc -l) modified"
  echo "bun: $(bun --version) (the workflow pins 1.4.5)"
  echo "date (UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo
} > "$out"
overall=0
step() {
  echo "================================================================" >> "$out"
  echo "\$ $*" >> "$out"
  "$@" >> "$out" 2>&1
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
{
  echo "================================================================"
  echo "tracked files modified after run: $(git status --porcelain --untracked-files=no | wc -l)"
  echo "overall: $overall"
} >> "$out"
exit $overall
