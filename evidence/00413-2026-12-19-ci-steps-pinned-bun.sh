#!/usr/bin/env bash
# Runs the steps of .github/workflows/ci.yml job `check`, in order, verbatim,
# in the checkout it is started from, with whichever bun is first on PATH.
# The Codecov upload step is not run. Prints the bun version in use beside the
# version ci.yml pins, so a mismatch is visible in the log.
set -u
pin=$(grep -m1 'bun-version' .github/workflows/ci.yml | sed "s/[^0-9.]//g")
echo "head: $(git rev-parse HEAD)"
echo "tree clean before: $(git status --porcelain | wc -l) changes (tracked or untracked)"
echo "bun: $(bun --version)  (ci.yml pins $pin)"
echo "temp files: $([ -n "${TMPDIR:-}" ] && echo 'TMPDIR set by the caller' || echo 'system default')"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
fail=0
step() {
  echo
  echo "===== \$ $* ====="
  "$@" 2>&1
  code=$?
  echo "===== exit $code: $* ====="
  [ $code -eq 0 ] || fail=1
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run check:pack
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
echo
echo "tree clean after: $(git status --porcelain --untracked-files=no | wc -l) tracked changes"
if [ -f coverage/lcov.info ]; then
  lf=$(grep -h '^LF:' coverage/lcov.info | cut -d: -f2 | paste -sd+ | bc)
  lh=$(grep -h '^LH:' coverage/lcov.info | cut -d: -f2 | paste -sd+ | bc)
  echo "lcov lines hit: $lh of $lf"
  for f in src/sheets/lib/rules.ts src/sheets/entities/DataValidationRule.ts src/sheets/entities/DataValidationRuleReadout.ts src/sheets/methods/set_data_validation/index.ts; do
    awk -v f="$f" '$0=="SF:"f{on=1} on&&/^LF:/{lf=substr($0,4)} on&&/^LH:/{lh=substr($0,4)} on&&/^end_of_record/{print "lcov " f ": " lh " of " lf; on=0}' coverage/lcov.info
  done
fi
echo "overall: $fail"
exit $fail
