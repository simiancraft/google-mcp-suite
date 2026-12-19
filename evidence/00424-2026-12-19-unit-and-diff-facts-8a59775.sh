#!/usr/bin/env bash
# Focused unit receipts for download_file and get_operation on a clean detached checkout of the
# head, in addition to the pipeline's own run: the issue's `bun test src/drive`, the test files
# this change owns (one line per case), `bun run capabilities` for drift, and facts about the
# branch's diff against main.
# Usage: unit-and-diff-facts.sh <clean checkout of the head, dependencies installed>
set -u
cd "$1" || exit 2
# bun prints one line per test case unless it sees an agent's environment; the pipeline has none.
unset CLAUDECODE CLAUDE_CODE_ENTRYPOINT AI_AGENT AGENT
echo "# Focused unit receipts on a clean checkout of the head"
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version) (CI pins 1.4.5)   node: $(node --version)"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
overall=0
step() {
  echo
  echo "===== \$ $* ====="
  local out code
  out=$("$@" 2>&1); code=$?
  if [ "${QUIET:-0}" = 1 ]; then
    printf '%s\n' "$out" | grep -E '^\(fail\)|^ *[0-9]+ (pass|fail)$|expect\(\) calls|^Ran [0-9]+ tests'
  else
    printf '%s\n' "$out"
  fi
  echo "===== exit $code ====="
  [ "$code" -eq 0 ] || overall=1
}
echo
echo "## The issue's command, totals only (every failure line would be shown)"
QUIET=1 step bun test src/drive
echo
echo "## The test files this change adds or edits, one line per case"
step bun test src/drive/lib/download.test.ts src/drive/methods/download_file src/drive/methods/get_operation src/drive/tools/read_file_content src/drive/tools/download_file_content src/drive/operations.test.ts
echo
echo "## The shared cap helper's tests (the helper is the same file as on main)"
QUIET=1 step bun test src/lib/limits.test.ts
echo
echo "## CAPABILITIES.md regenerated from the registries"
step bun run capabilities
echo "tracked changes after (a nonzero count would mean capabilities rewrote a tracked file): $(git status --porcelain --untracked-files=no | wc -l)"
echo
echo "## What the branch changes against main (git diff --stat origin/main...HEAD; origin/main $(git rev-parse origin/main); merge base $(git merge-base origin/main HEAD))"
git diff --stat origin/main...HEAD
echo
echo "## Surfaces the issue says to preserve: files changed against main"
for p in src/lib src/drive/tools/upload_file_revision src/drive/methods/export_file src/drive/methods/update_file_from_path src/drive/lib/save.ts src/drive/lib/save.test.ts src/drive/lib/upload.ts src/drive/tools/read_file_content/schema.ts src/drive/tools/read_file_content/index.ts src/drive/tools/download_file_content/schema.ts src/drive/tools/download_file_content/index.ts src/drive/tools/registry.ts src/lib/server.ts src/lib/operation.ts src/gmail src/calendar src/sheets src/docs src/host src/suite package.json bun.lock .github; do
  printf '%-56s %s changed files\n' "$p" "$(git diff --name-only origin/main...HEAD -- "$p" | wc -l)"
done
echo
echo "## The one change under src/auth/files.ts (a comment)"
git diff origin/main...HEAD -- src/auth/files.ts
echo
echo "## The inline cap"
grep -n 'MAX_DOWNLOAD_BYTES\s*=' src/lib/limits.ts
echo "assertWithinCap calls in the two inline tools at the head: read_file_content $(grep -c 'assertWithinCap(' src/drive/tools/read_file_content/handler.ts), download_file_content $(grep -c 'assertWithinCap(' src/drive/tools/download_file_content/handler.ts); at main: read_file_content $(git show origin/main:src/drive/tools/read_file_content/handler.ts | grep -c 'assertWithinCap('), download_file_content $(git show origin/main:src/drive/tools/download_file_content/handler.ts | grep -c 'assertWithinCap(')"
echo
echo "## Operation counts as the documents state them"
grep -n -o -E '[0-9]+ operations[^.|]{0,60}' README.md ADOPTING.md src/drive/README.md src/drive/COVERAGE.md src/drive/CAPABILITIES.md | head -20
grep -n 'counts:' src/drive/operations.test.ts
echo
echo "## schema.output.parse in the two new handler tests"
for f in src/drive/methods/download_file/handler.test.ts src/drive/methods/get_operation/handler.test.ts src/drive/lib/download.test.ts; do echo "$f: $(grep -c 'schema.output.parse\|DownloadOperation.parse' "$f") parse calls, $(grep -cE "^\s*(it|test)\(" "$f") cases"; done
echo
echo "## Em dashes in the lines the branch adds: $(git diff origin/main...HEAD | grep '^+' | grep -c $'\xe2\x80\x94')"
echo
echo "## overall: $([ "$overall" -eq 0 ] && echo 'every step exited 0' || echo 'A STEP FAILED')"
exit "$overall"
