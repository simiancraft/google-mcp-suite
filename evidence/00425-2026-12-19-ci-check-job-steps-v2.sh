#!/usr/bin/env bash
# The run steps of the `check` job in .github/workflows/ci.yml, in order and in the pipeline's
# own form, on a clean detached checkout of the head; then the issue's `bun test src/drive`,
# the files this change owns, and `bun run capabilities`.
# This is the second version. The first (ci-check-job-steps.sh) predates the step
# `bun run check:pack`, which the workflow runs between the build and the typecheck from main at
# 79005ef on. This version runs that step in its place and, because the step prints nothing when
# it passes, reports the numbers it judges (files and unpacked bytes of `npm pack --dry-run`)
# against the limits in scripts/packlist.ts.
# Usage: ci-check-job-steps-v2.sh <clean checkout of the head>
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
OWN='^src\/drive\/methods\/update_file_from_path\/|^src\/drive\/tools\/upload_file_revision\/|^src\/drive\/methods\/update_file\/|^src\/drive\/operations\.test\.ts:|^src\/lib\/limits\.test\.ts:|^src\/suite\/counts\.test\.ts:|^src\/drive\/lib\/upload\.test\.ts:'
step() {
  echo
  echo "===== \$ $* ====="
  local out code
  out=$("$@" 2>&1); code=$?
  # Test steps print one line per case; keep the cases this change owns and the totals.
  if [ "$1 $2" = "bun test" ] && [ "$(printf '%s\n' "$out" | wc -l)" -gt 120 ]; then
    echo "[... the other test files' lines are omitted here; this change's files, any failure, and the totals follow ...]"
    printf '%s\n' "$out" | awk -v own="$OWN" '
      /^src\// { show = ($0 ~ own) }
      /^\(fail\)/ { print; next }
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
step bun run check:pack
echo
echo "## What check:pack judged (npm pack --dry-run --json on the dist just built; npm $(npm --version))"
npm pack --dry-run --json 2>/dev/null | node -e '
  const r = JSON.parse(require("fs").readFileSync(0, "utf8"));
  const p = Object.values(r)[0];
  const own = p.files.filter((f) => f.path.includes("update_file_from_path"));
  console.log(`files: ${p.files.length}   unpacked bytes: ${p.unpackedSize}`);
  console.log(`of them under update_file_from_path: ${own.length} files, ${own.reduce((n, f) => n + f.size, 0)} bytes`);
  for (const f of own) console.log(`  ${f.path}  ${f.size}`);'
echo "limits, from scripts/packlist.ts: $(grep -E '^const max(Files|Bytes)' scripts/packlist.ts | tr '\n' ' ')"
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
step bun test src/drive
step bun test src/drive/methods/update_file_from_path src/drive/tools/upload_file_revision src/drive/methods/update_file src/drive/operations.test.ts src/lib/limits.test.ts src/suite/counts.test.ts
step bun run capabilities
echo
echo "tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
echo "untracked, not ignored, after: $(git status --porcelain | grep -c '^??')"
echo
echo "===== Focused checks, same checkout, same run ====="
echo
echo "## Coverage of the changed source files, from coverage/lcov.info written by the test step above"
for f in src/drive/methods/update_file_from_path/handler.ts src/drive/methods/update_file_from_path/index.ts src/drive/methods/update_file_from_path/schema.ts src/drive/tools/upload_file_revision/handler.ts src/lib/limits.ts src/drive/lib/upload.ts src/drive/lib/content.ts src/drive/methods/registry.ts src/drive/instructions.ts; do
  awk -v f="$f" '
    $0 == "SF:" f { on = 1 }
    on && /^LF:/ { lf = substr($0, 4) } on && /^LH:/ { lh = substr($0, 4) }
    on && /^FNF:/ { fnf = substr($0, 5) } on && /^FNH:/ { fnh = substr($0, 5) }
    on && /^end_of_record/ { printf "%s: lines %s/%s, functions %s/%s\n", f, lh, lf, fnh + 0, fnf + 0; on = 0; found = 1 }
    END { if (!found) printf "%s: NOT IN lcov.info\n", f }' coverage/lcov.info
done
echo
echo "## What the branch changes against main (git diff --stat origin/main...HEAD; merge base $(git merge-base origin/main HEAD))"
git diff --stat origin/main...HEAD
echo
echo "## Surfaces the issue says to preserve: files changed against main"
for p in src/drive/lib/upload.ts src/drive/lib/upload.test.ts src/auth src/drive/methods/update_file src/drive/methods/create_file_from_path src/drive/tools/upload_file_revision/schema.ts src/drive/tools/upload_file_revision/index.ts src/drive/tools/read_file_content src/drive/tools/download_file_content src/drive/tools/create_file src/gmail src/host src/suite package.json bun.lock .github; do
  printf '%-52s %s changed files\n' "$p" "$(git diff --name-only origin/main...HEAD -- "$p" | wc -l)"
done
echo
echo "## overall: $([ "$overall" -eq 0 ] && echo 'every step exited 0' || echo 'A STEP FAILED')"
exit "$overall"
