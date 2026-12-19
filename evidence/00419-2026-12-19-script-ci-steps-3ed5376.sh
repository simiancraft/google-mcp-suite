#!/usr/bin/env bash
# Runs the steps of .github/workflows/ci.yml job `check`, in order, verbatim.
# Usage: ci-steps.sh <repo-dir>
set -u
cd "$1" || exit 2
echo "## head: $(git rev-parse HEAD)"
echo "## tracked files modified before: $(git status --short --untracked-files=no | wc -l)"
echo "## bun: $(bun --version) (ci.yml pins 1.4.5)"
echo "## date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
overall=0
step() {
  echo
  echo "## step: $*"
  "$@" 2>&1
  code=$?
  echo "## exit: $code  ($*)"
  [ "$code" -eq 0 ] || overall=1
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo
echo "## lcov totals (coverage/lcov.info): lines found/hit, functions found/hit"
awk -F: '/^LF:/{lf+=$2}/^LH:/{lh+=$2}/^FNF:/{fnf+=$2}/^FNH:/{fnh+=$2}END{printf "LF=%d LH=%d FNF=%d FNH=%d\n",lf,lh,fnf,fnh}' coverage/lcov.info
echo "## lcov records for paths this change touches:"
awk -F: '/^SF:/{sf=$2}/^LF:/{lf=$2}/^LH:/{lh=$2}/^FNF:/{fnf=$2}/^FNH:/{fnh=$2}/^end_of_record/{if(sf ~ /src\/chat\/(tools\/create_conversation|lib\/(conversation|account)|entities\/Conversation|tools\/registry|operation|service)/)printf "%s lines %d/%d functions %d/%d\n",sf,lh,lf,fnh,fnf}' coverage/lcov.info
echo "## tracked files modified after: $(git status --short --untracked-files=no | wc -l)"
echo "## overall exit: $overall"
exit $overall
