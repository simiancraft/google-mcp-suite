#!/usr/bin/env bash
# The run steps of the `check` job in .github/workflows/ci.yml, in order and in the pipeline's
# own form, on a clean detached checkout of the head; then the issue's `bun test src/drive`,
# the regression file alone, and `bun run capabilities`.
# Usage: ci-steps.sh <clean checkout of the head>
set -u
cd "$1" || exit 2
# bun prints one line per test case unless it sees an agent's environment; the pipeline has none.
unset CLAUDECODE AI_AGENT AGENT
echo "# The CI check job's steps, run in the pipeline's own form on a clean checkout of the head"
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
  # Test steps print one line per case; keep the cases this change owns and the totals.
  if [ "$1 $2" = "bun test" ] && [ "$(printf '%s\n' "$out" | wc -l)" -gt 80 ]; then
    echo "[... the other test files' lines are omitted here; this change's files and the totals follow ...]"
    printf '%s\n' "$out" | awk '
      /^src\// { show = ($0 ~ /^src\/drive\/lib\/save\.test\.ts:|^src\/drive\/methods\/export_file\//) }
      /^ *[0-9]+ pass$/ { show = 1; print "" }
      show { print }'
  else
    printf '%s\n' "$out"
  fi
  echo "===== exit $code ====="
  [ "$code" -eq 0 ] || overall=1
}
step bun install --frozen-lockfile
step bun run lint
step bun run build
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
step bun test src/drive
step bun test src/drive/lib/save.test.ts
step bun run capabilities
echo
echo "tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
echo "untracked, not ignored, after: $(git status --porcelain | grep -c '^??')"
echo
echo "===== Focused checks, same checkout, same run ====="
echo
echo "## Coverage of the five new source files, from coverage/lcov.info written by the test step above"
for f in src/drive/lib/save.ts src/drive/methods/export_file/handler.ts src/drive/methods/export_file/index.ts src/drive/methods/export_file/schema.ts src/drive/entities/SavedFile.ts; do
  awk -v f="$f" '
    $0 == "SF:" f { on = 1 }
    on && /^LF:/ { lf = substr($0, 4) } on && /^LH:/ { lh = substr($0, 4) }
    on && /^FNF:/ { fnf = substr($0, 5) } on && /^FNH:/ { fnh = substr($0, 5) }
    on && /^end_of_record/ { printf "%s: lines %s/%s, functions %s/%s\n", f, lh, lf, fnh + 0, fnf + 0; on = 0; found = 1 }
    END { if (!found) printf "%s: NOT IN lcov.info\n", f }' coverage/lcov.info
done
echo
echo "## What this head adds on top of 685d17a (git diff --stat 685d17a HEAD)"
git diff --stat 685d17a HEAD
echo
echo "## What the branch changes against main (git diff --stat origin/main...HEAD; merge base $(git merge-base origin/main HEAD))"
git diff --stat origin/main...HEAD
echo
echo "## Surfaces the issue says to leave alone: files changed against main"
for p in src/drive/tools src/drive/lib/content.ts src/drive/lib/upload.ts src/lib src/gmail src/host src/suite package.json bun.lock .github; do
  printf '%-28s %s changed files\n' "$p" "$(git diff --name-only origin/main...HEAD -- "$p" | wc -l)"
done
echo
echo "## overall: $([ "$overall" -eq 0 ] && echo 'every step exited 0' || echo 'A STEP FAILED')"
exit "$overall"
