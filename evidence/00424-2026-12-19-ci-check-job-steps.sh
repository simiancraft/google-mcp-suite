#!/usr/bin/env bash
# The run steps of the `check` job in .github/workflows/ci.yml, in order and in the pipeline's
# own form, on a clean detached checkout of the head; then the issue's `bun test src/drive`,
# the test files this change owns, and `bun run capabilities`.
# Usage: ci-check-job-steps.sh <clean checkout of the head>
set -u
cd "$1" || exit 2
# bun prints one line per test case unless it sees an agent's environment; the pipeline has none.
unset CLAUDECODE CLAUDE_CODE_ENTRYPOINT AI_AGENT AGENT
echo "# The CI check job's steps, run in the pipeline's own form on a clean checkout of the head"
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version) (CI pins 1.4.5)   node: $(node --version)"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
overall=0
OWN='^src\/drive\/lib\/download\.test\.ts:|^src\/drive\/methods\/download_file\/|^src\/drive\/methods\/get_operation\/|^src\/drive\/tools\/read_file_content\/|^src\/drive\/tools\/download_file_content\/|^src\/drive\/operations\.test\.ts:|^src\/lib\/limits\.test\.ts:'
step() {
  echo
  echo "===== \$ $* ====="
  local out code
  out=$("$@" 2>&1); code=$?
  # Test steps print one line per case; keep the cases this change owns and the totals.
  if [ "$1 $2" = "bun test" ] && [ "$(printf '%s\n' "$out" | wc -l)" -gt 150 ]; then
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
  const own = p.files.filter((f) => /drive\/(methods\/(download_file|get_operation)\/|lib\/download\.|entities\/DownloadOperation\.)/.test(f.path));
  console.log(`files: ${p.files.length}   unpacked bytes: ${p.unpackedSize}`);
  console.log(`of them belonging to the two new operations: ${own.length} files, ${own.reduce((n, f) => n + f.size, 0)} bytes`);
  for (const f of own) console.log(`  ${f.path}  ${f.size}`);'
echo "limits, from scripts/packlist.ts: $(grep -E '^(export )?const max(Files|Bytes|[A-Za-z]*)' scripts/packlist.ts | tr '\n' ' ')"
step bun run typecheck
step bun test --coverage --coverage-reporter=lcov
step bun run check:knip
step bun test src/drive
step bun test src/drive/lib/download.test.ts src/drive/methods/download_file src/drive/methods/get_operation src/drive/tools/read_file_content src/drive/tools/download_file_content src/drive/operations.test.ts src/lib/limits.test.ts
step bun run capabilities
echo
echo "tracked changes after (a nonzero count would mean lint, build, or capabilities rewrote a tracked file): $(git status --porcelain --untracked-files=no | wc -l)"
echo "untracked, not ignored, after: $(git status --porcelain | grep -c '^??')"
echo
echo "===== Focused checks, same checkout, same run ====="
echo
echo "## Coverage of the new and changed source files, from coverage/lcov.info written by the test step above"
for f in src/drive/lib/download.ts src/drive/methods/download_file/handler.ts src/drive/methods/download_file/index.ts src/drive/methods/download_file/schema.ts src/drive/methods/get_operation/handler.ts src/drive/methods/get_operation/index.ts src/drive/methods/get_operation/schema.ts src/drive/entities/DownloadOperation.ts src/lib/limits.ts src/drive/lib/content.ts src/drive/tools/read_file_content/handler.ts src/drive/tools/download_file_content/handler.ts src/drive/methods/registry.ts src/drive/instructions.ts; do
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
for p in src/drive/tools/upload_file_revision src/drive/methods/export_file src/drive/lib/save.ts src/drive/lib/save.test.ts src/drive/lib/upload.ts src/drive/tools/read_file_content/schema.ts src/drive/tools/read_file_content/index.ts src/drive/tools/download_file_content/schema.ts src/drive/tools/download_file_content/index.ts src/drive/tools/registry.ts src/auth/files.ts src/lib/server.ts src/lib/operation.ts src/gmail src/calendar src/sheets src/docs src/host src/suite package.json bun.lock .github; do
  printf '%-56s %s changed files\n' "$p" "$(git diff --name-only origin/main...HEAD -- "$p" | wc -l)"
done
echo
echo "## The one change under src/auth/files.ts (a comment)"
git diff origin/main...HEAD -- src/auth/files.ts
echo
echo "## The inline cap: the constant at the head, and the lines of the branch's diff that define or change a cap constant"
grep -n 'MAX_DOWNLOAD_BYTES\s*=' src/lib/limits.ts
echo "changed lines naming MAX_DOWNLOAD_BYTES or MIB in src/lib/limits.ts: $(git diff origin/main...HEAD -- src/lib/limits.ts | grep -E '^[+-][^+-]' | grep -cE 'MAX_DOWNLOAD_BYTES|MIB')"
echo "assertWithinCap calls in the two inline tools at the head: read_file_content $(grep -c 'assertWithinCap(' src/drive/tools/read_file_content/handler.ts), download_file_content $(grep -c 'assertWithinCap(' src/drive/tools/download_file_content/handler.ts); at main: read_file_content $(git show origin/main:src/drive/tools/read_file_content/handler.ts | grep -c 'assertWithinCap('), download_file_content $(git show origin/main:src/drive/tools/download_file_content/handler.ts | grep -c 'assertWithinCap(')"
echo
echo "## Em dashes in the lines the branch adds: $(git diff origin/main...HEAD | grep '^+' | grep -c '—')"
echo
echo "## overall: $([ "$overall" -eq 0 ] && echo 'every step exited 0' || echo 'A STEP FAILED')"
exit "$overall"
