#!/usr/bin/env bash
# Runs the steps of the `check` job in .github/workflows/ci.yml, in order, recording each exit code.
set -u
cd "$(git rev-parse --show-toplevel)"
echo "# CI \`check\` job steps (.github/workflows/ci.yml), run locally"
echo "# commit: $(git rev-parse HEAD)"
echo "# tree clean before run: $(git status --porcelain --untracked-files=no | wc -l) modified tracked files"
echo "# bun: $(bun --version)  node: $(node --version)  date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
overall=0
step() {
  echo
  echo "===== \$ $* ====="
  env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT "$@" 2>&1
  code=$?
  echo "===== exit code: $code  ($*) ====="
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
echo "# tree clean after run: $(git status --porcelain --untracked-files=no | wc -l) modified tracked files"
echo "# overall: $overall"
exit $overall
