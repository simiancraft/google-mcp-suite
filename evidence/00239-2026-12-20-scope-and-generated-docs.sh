#!/usr/bin/env bash
# Read-only facts about the commit under proof, from a clean checkout of it: what moved, whether
# the generated documents are current, the counts, and every remaining bare `get_spreadsheet`.
# Usage: scope-and-generated-docs.sh <clean checkout at the head> <base commit>
cd "$1" || exit 2
base="$2"
echo "# Scope, generated documents, and counts at $(git rev-parse HEAD) against $base"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ); bun $(bun --version)"
echo "commits from the base to the head: $(git rev-list --count "$base"..HEAD)"

echo; echo "## A. Files changed, with rename similarity (git diff -M --name-status)"
git diff -M --name-status "$base" HEAD

echo; echo "## B. The renamed method, file by file (git diff -M --stat on the four files)"
git diff -M --stat "$base" HEAD -- src/sheets/methods/get_spreadsheet src/sheets/methods/rest_get_spreadsheet
echo "lines that differ in index.ts and handler.test.ts across the rename:"
git diff -M --unified=0 "$base" HEAD -- src/sheets/methods/get_spreadsheet src/sheets/methods/rest_get_spreadsheet | grep -E '^[-+][^-+]'
for f in handler.ts schema.ts; do
  echo "blob $f: base $(git rev-parse "$base:src/sheets/methods/get_spreadsheet/$f") head $(git rev-parse "HEAD:src/sheets/methods/rest_get_spreadsheet/$f")"
done

echo; echo "## C. Regenerating the generated documents changes nothing"
echo "\$ bun run capabilities"
bun run capabilities 2>&1 | tail -3
echo "[exit ${PIPESTATUS[0]}]"
echo "tracked changes after regenerating: $(git status --porcelain --untracked-files=no | wc -l)"

echo; echo "## D. Counts: the registries, and the marked counts in the prose"
bun -e "
import { tools } from './src/sheets/tools/registry.ts';
import { methods } from './src/sheets/methods/registry.ts';
console.log('sheets tools registry: ' + Object.keys(tools).length + ' ' + JSON.stringify(Object.keys(tools)));
console.log('sheets methods registry: ' + Object.keys(methods).length);
console.log('sheets operations: ' + (Object.keys(tools).length + Object.keys(methods).length));
"
for f in README.md ADOPTING.md src/sheets/README.md src/sheets/COVERAGE.md src/sheets/CAPABILITIES.md; do
  echo "$f: $(grep -oE '[0-9]+<!-- count:(sheets\.[a-z]+|suite\.operations) -->' "$f" | sort | uniq -c | sed -E 's/^ +//' | paste -sd';' | sed 's/;/; /g')"
done
echo "src/sheets/CAPABILITIES.md first line of counts: $(grep -m1 -E '^[0-9]+ operations' src/sheets/CAPABILITIES.md | cut -c1-60)"
echo "src/sheets/CAPABILITIES.md rows: MCP Tool $(grep -c '| MCP Tool |' src/sheets/CAPABILITIES.md), REST Method $(grep -c '| REST Method |' src/sheets/CAPABILITIES.md)"
grep -nE '^\| \[`(rest_)?get_spreadsheet`\]' src/sheets/CAPABILITIES.md | cut -c1-150

echo; echo "## E. Every bare get_spreadsheet left in tracked files (not rest_get_spreadsheet, not get_spreadsheet_by_data_filter, not a path)"
echo "CHANGELOG.md (generated release history) and the tool's own folder are left out."
git grep -nP '(?<![_a-zA-Z/])get_spreadsheet(?!_by_data_filter|/)' -- . ':!CHANGELOG.md' ':!src/sheets/tools/get_spreadsheet' | cut -c1-210
echo "files with a match: $(git grep -lP '(?<![_a-zA-Z/])get_spreadsheet(?!_by_data_filter|/)' -- . ':!CHANGELOG.md' ':!src/sheets/tools/get_spreadsheet' | paste -sd' ')"
echo; echo "tracked changes at the end: $(git status --porcelain --untracked-files=no | wc -l)"
