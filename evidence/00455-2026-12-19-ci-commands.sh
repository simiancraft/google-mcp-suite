#!/usr/bin/env bash
# Runs the commands of .github/workflows/ci.yml job `check`, in order, in the checkout given as $1.
set -u
cd "$1"
echo "# commit: $(git rev-parse HEAD)"
echo "# tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
echo "# bun $(bun --version) (CI pins 1.4.5); $(uname -sr)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
overall=0
run() {
  echo
  echo "\$ $*"
  "$@" 2>&1
  local code=$?
  echo "[exit $code]"
  [ $code -eq 0 ] || overall=1
}
run bun install --frozen-lockfile
run bun run lint
run bun run build
run bun run typecheck
run bun test --coverage --coverage-reporter=lcov
run bun run check:knip
echo
echo "# tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
echo "# appendix: line coverage of the changed source files, read from coverage/lcov.info"
awk -F: '/^SF:/{f=$2} /^LF:/{lf=$2} /^LH:/{lh=$2; if (f ~ /calendar\/lib\/event-times.ts|calendar\/lib\/event-write.ts|calendar\/tools\/update_event\/handler.ts|calendar\/methods\/patch_event\/schema.ts/) print f": "lh" of "lf" lines"}' coverage/lcov.info
echo "# appendix: files in lcov with any uncovered line: $(awk -F: '/^LF:/{lf=$2} /^LH:/{if ($2 != lf) n++} END{print n+0}' coverage/lcov.info)"
echo "# overall: $([ $overall -eq 0 ] && echo PASS || echo FAIL)"
exit $overall
