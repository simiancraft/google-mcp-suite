#!/usr/bin/env bash
# The run commands of the check job in .github/workflows/ci.yml, in order, from the repository root.
# The Codecov upload step is not run. Usage: ci-steps.sh <repo root, a clean checkout of the commit>
cd "$1" || exit 2
echo "# The run commands of the check job in .github/workflows/ci.yml, in order"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "HEAD: $(git rev-parse HEAD)"
echo "changes before (tracked or untracked): $(git status --porcelain | wc -l)"
echo "bun $(bun --version); node $(node --version)   (the workflow pins bun $(grep -m1 'bun-version' .github/workflows/ci.yml | sed 's/[^0-9.]//g'))"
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
if [ -f coverage/lcov.info ]; then
  lf=$(grep -h '^LF:' coverage/lcov.info | cut -d: -f2 | paste -sd+ | bc)
  lh=$(grep -h '^LH:' coverage/lcov.info | cut -d: -f2 | paste -sd+ | bc)
  echo "lcov lines hit, all files: $lh of $lf"
  for f in $(git diff --name-only HEAD~1 HEAD -- 'src/**/*.ts' | grep -v '\.test\.ts$'); do
    awk -v f="$f" '$0=="SF:"f{on=1} on&&/^LF:/{lf=substr($0,4)} on&&/^LH:/{lh=substr($0,4)} on&&/^end_of_record/{print "lcov " f ": " lh " of " lf; on=0; seen=1} END{if(!seen) print "lcov " f ": no record"}' coverage/lcov.info
  done
fi
echo "overall: $overall"
exit $overall
