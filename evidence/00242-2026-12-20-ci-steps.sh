#!/usr/bin/env bash
# The run commands of the `check` job in .github/workflows/ci.yml, in order and verbatim, in a
# clean checkout of the commit under proof. The Codecov upload step is not run.
# Usage: ci-steps.sh <clean checkout>     (put the bun the workflow pins first on PATH)
cd "$1" || exit 2
pin=$(grep -m1 'bun-version' .github/workflows/ci.yml | sed "s/[^0-9.]//g")
echo "# The run commands of the check job in .github/workflows/ci.yml, in order"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "HEAD: $(git rev-parse HEAD)"
echo "changes before (tracked or untracked): $(git status --porcelain | wc -l)"
echo "bun $(bun --version) (the workflow pins $pin); node $(node --version)"
overall=0
step() {
  echo
  echo "===== \$ $* ====="
  "$@" 2>&1
  code=$?
  echo "===== exit $code: $* ====="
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
  for f in src/sheets/tools/append_values/handler.ts src/sheets/tools/append_values/index.ts src/sheets/tools/append_values/schema.ts src/sheets/tools/batch_clear_values/handler.ts src/sheets/tools/batch_clear_values/index.ts src/sheets/tools/batch_clear_values/schema.ts src/sheets/tools/registry.ts src/sheets/methods/rest_append_values/handler.ts src/sheets/methods/rest_append_values/index.ts src/sheets/methods/rest_append_values/schema.ts src/sheets/methods/rest_batch_clear_values/handler.ts src/sheets/methods/rest_batch_clear_values/index.ts src/sheets/methods/rest_batch_clear_values/schema.ts src/sheets/methods/registry.ts src/sheets/instructions.ts; do
    awk -v f="$f" '$0=="SF:"f{on=1} on&&/^LF:/{lf=substr($0,4)} on&&/^LH:/{lh=substr($0,4)} on&&/^end_of_record/{print "lcov " f ": " lh " of " lf; on=0}' coverage/lcov.info
  done
fi
echo "overall: $overall"
exit $overall
