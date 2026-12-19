#!/usr/bin/env bash
# `bun run check`, the repository's pre-PR gate (AGENTS.md, "Common commands"), in a clean checkout.
# Its first step is `biome check --write`, so the tracked tree is compared before and after.
# Usage: check-script.sh <installed worktree>
cd "$1" || exit 2
echo "head: $(git rev-parse HEAD)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l); untracked files: $(git status --porcelain | grep -c '^??')"
echo "bun: $(bun --version)"
echo "check script: $(python3 -I -c "import json; print(json.load(open('package.json'))['scripts']['check'])")"
echo
echo "\$ bun run check"
bun run check 2>&1
code=$?
echo "--- exit code: $code (bun run check)"
echo "tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
exit $code
