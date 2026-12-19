#!/usr/bin/env bash
# `bun run prepublishOnly` (bun run build && bun run typecheck && bun test) on a clean detached
# checkout of the head, with the per-case lines of the other test files filtered out.
# Usage: prepublish-only.sh <clean checkout of the head, dependencies installed>
set -u
cd "$1" || exit 2
# bun prints one line per test case unless it sees an agent's environment; the pipeline has none.
unset CLAUDECODE AI_AGENT AGENT
echo "# The prepublishOnly script, on a clean detached checkout of the head"
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version) (CI pins 1.4.5)   node: $(node --version)"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
echo "the script, from package.json: $(grep '"prepublishOnly"' package.json | sed 's/^ *//')"
OWN='^src\/drive\/methods\/update_file_from_path\/|^src\/drive\/tools\/upload_file_revision\/|^src\/drive\/methods\/update_file\/|^src\/drive\/operations\.test\.ts:|^src\/lib\/limits\.test\.ts:|^src\/suite\/counts\.test\.ts:|^src\/drive\/lib\/upload\.test\.ts:'
echo
echo "===== \$ bun run prepublishOnly ====="
out=$(bun run prepublishOnly 2>&1); code=$?
echo "[... the other test files' lines are omitted; this change's files, any failure, and the totals follow ...]"
printf '%s\n' "$out" | awk -v own="$OWN" '
  /^\$ / || /^bun test v/ { print; next }
  /^src\// { show = ($0 ~ own) }
  /^\(fail\)/ { print; next }
  /^ *[0-9]+ pass$/ { show = 1; print "" }
  show { print }'
echo "===== exit $code ====="
echo
echo "tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
exit "$code"
