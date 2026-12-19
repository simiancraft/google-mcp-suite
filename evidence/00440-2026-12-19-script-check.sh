#!/usr/bin/env bash
# Runs the repository's pre-PR gate, `bun run check` (lint-fix, build, typecheck, test with
# coverage, knip), and records its exit code and whether it changed any tracked file.
# Run from the root of a clean checkout after `bun install --frozen-lockfile`.
set -u
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version)"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "tree before: $(git status --porcelain | wc -l) changed or untracked files"
echo
echo "=== bun run check ==="
bun run check 2>&1
code=$?
echo "--- exit $code: bun run check ---"
echo "tree after: $(git status --porcelain | wc -l) changed or untracked files"
exit $code
