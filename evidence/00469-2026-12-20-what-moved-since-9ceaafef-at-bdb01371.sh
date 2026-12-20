#!/usr/bin/env bash
# Read-only: what differs between the commit the earlier receipts were captured at and the head.
# Usage: what-moved.sh <head checkout, built> <prior checkout, built> <work dir>
# The work dir holds:
#   head-tools-list.json              written by served-surface.mjs for the head checkout
#   head-update-spreadsheet-definition.json   written by the same run
#   stored-tools-list-at-prior.json   evidence/00469-2026-12-20-sheets-tools-list-at-9ceaafef.json
#   stored-entry-at-prior.json        evidence/00469-2026-12-20-update-spreadsheet-entry-at-9ceaafef.json
head="$1"; prior="$2"; work="$3"
h=$(git -C "$head" rev-parse HEAD); p=$(git -C "$prior" rev-parse HEAD)
echo "# What differs between $p (earlier receipts) and $h (the head)"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo
echo "## A. The tree"
echo "\$ git rev-list --count $p..$h; git log --format='%H %s' $p..$h"
git -C "$head" rev-list --count "$p..$h"
git -C "$head" log --format='%H %s' "$p..$h"
echo "\$ git diff --stat $p $h"
git -C "$head" diff --stat "$p" "$h"
echo "\$ git ls-tree -r (path and blob id of every tracked file at each commit)"
git -C "$head" ls-tree -r "$p" | awk '{print $4, $3}' | LC_ALL=C sort > "$work/tree-prior.txt"
git -C "$head" ls-tree -r "$h" | awk '{print $4, $3}' | LC_ALL=C sort > "$work/tree-head.txt"
echo "tracked files: prior $(wc -l < "$work/tree-prior.txt"), head $(wc -l < "$work/tree-head.txt")"
echo "files with the same path and blob id at both: $(LC_ALL=C comm -12 "$work/tree-prior.txt" "$work/tree-head.txt" | wc -l)"
echo "paths whose blob id differs, or that exist at one commit only:"
LC_ALL=C comm -3 "$work/tree-prior.txt" "$work/tree-head.txt" | awk '{print $1}' | sort -u | sed 's/^/  /'
echo "\$ git diff $p $h"
git -C "$head" diff "$p" "$h"
echo "\$ git diff --word-diff=porcelain $p $h   (words removed or added, line breaks aside)"
git -C "$head" diff --word-diff=porcelain "$p" "$h" -- src/sheets/COVERAGE.md | grep -E '^[-+][^-+]' | sed 's/^/  /'
echo
echo "## B. The build output (tsc to dist at each commit, on clean checkouts)"
sums() { (cd "$1/dist" && find . -type f | LC_ALL=C sort | xargs sha256sum); }
sums "$prior" > "$work/dist-prior.txt"
sums "$head" > "$work/dist-head.txt"
echo "files in dist: prior $(wc -l < "$work/dist-prior.txt"), head $(wc -l < "$work/dist-head.txt")"
echo "sha256 over the sorted list of (sha256, path): prior $(sha256sum < "$work/dist-prior.txt" | cut -d' ' -f1)"
echo "sha256 over the sorted list of (sha256, path): head  $(sha256sum < "$work/dist-head.txt" | cut -d' ' -f1)"
d=$(diff "$work/dist-prior.txt" "$work/dist-head.txt"); echo "files that differ: ${d:-(none)}"
echo
echo "## C. tools/list of the built Sheets server at the head against the copy stored at $p"
canon() { jq -S -c '.tools' "$1" | sha256sum | cut -d' ' -f1; }
echo "stored copy, commit field: $(jq -r .commit "$work/stored-tools-list-at-prior.json"); entries: $(jq '.tools | length' "$work/stored-tools-list-at-prior.json"); sha256 of .tools, keys sorted: $(canon "$work/stored-tools-list-at-prior.json")"
echo "head,        commit field: $(jq -r .commit "$work/head-tools-list.json"); entries: $(jq '.tools | length' "$work/head-tools-list.json"); sha256 of .tools, keys sorted: $(canon "$work/head-tools-list.json")"
echo "update_spreadsheet entry, sha256 of the file: stored $(sha256sum < "$work/stored-entry-at-prior.json" | cut -d' ' -f1)"
echo "update_spreadsheet entry, sha256 of the file: head   $(sha256sum < "$work/head-update-spreadsheet-definition.json" | cut -d' ' -f1)"
echo
echo "## D. Files the earlier receipts read, by blob id at each commit"
for f in src/sheets/CAPABILITIES.md src/sheets/README.md README.md ADOPTING.md src/sheets/instructions.ts src/sheets/tools/registry.ts src/sheets/operations.test.ts src/sheets/service.test.ts src/lib/capabilities.ts src/sheets/COVERAGE.md; do
  a=$(git -C "$head" rev-parse "$p:$f"); b=$(git -C "$head" rev-parse "$h:$f")
  echo "$([ "$a" = "$b" ] && echo same || echo DIFFERS)  $f  $a  $b"
done
