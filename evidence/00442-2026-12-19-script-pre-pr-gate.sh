#!/usr/bin/env bash
# The repository's pre-PR gate (AGENTS.md, "Common commands"), run from the checkout root after a
# frozen install. `bun run check` is lint:fix, build, typecheck, test with coverage, and knip.
# lint:fix may rewrite files, so the tracked tree is compared before and after.
set -u
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version) (ci.yml pins 1.4.5)"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
echo
echo '$ bun install --frozen-lockfile'
bun install --frozen-lockfile 2>&1
install=$?
echo "--- exit $install: bun install --frozen-lockfile ---"
echo
echo '$ bun run check'
bun run check 2>&1
check=$?
echo "--- exit $check: bun run check ---"
echo
echo "tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
echo "head after: $(git rev-parse HEAD)"
[ $install -eq 0 ] && [ $check -eq 0 ]
