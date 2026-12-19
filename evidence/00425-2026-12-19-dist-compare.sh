#!/usr/bin/env bash
# Does the base's movement change what the build emits for this branch? Build the previous proved
# head and the current head, each in a clean checkout with its own tsconfig files, and compare the
# two dist trees file by file.
# Usage: dist-compare.sh <clean checkout of the previous head, dependencies installed> <clean checkout of the current head, dependencies installed>
set -u
prev=$1; head=$2
echo "# dist of the previous proved head against dist of the current head"
echo "previous: $(git -C "$prev" rev-parse HEAD)"
echo "current:  $(git -C "$head" rev-parse HEAD)"
echo "bun: $(bun --version)   node: $(node --version)   date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo
echo "## Files that differ between the two commits (git diff --stat)"
git -C "$head" diff --stat "$(git -C "$prev" rev-parse HEAD)" "$(git -C "$head" rev-parse HEAD)"
echo
for d in "$prev" "$head"; do (cd "$d" && bun run build >/dev/null 2>&1; echo "bun run build at $(git rev-parse --short HEAD): exit $?"); done
echo
count() { find "$1/dist" -type f | wc -l; }
digest() { (cd "$1/dist" && find . -type f | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -d' ' -f1); }
echo "files in dist: previous $(count "$prev"), current $(count "$head")"
echo "sha256 over every file's sha256 and path: previous $(digest "$prev")"
echo "                                          current  $(digest "$head")"
echo
echo "## diff -rq previous/dist current/dist"
out=$(diff -rq "$prev/dist" "$head/dist" 2>&1 | sed "s#$prev#previous#g; s#$head#current#g"); code=$?
[ -n "$out" ] && printf '%s\n' "$out" | head -200
echo "(end of diff; $(printf '%s' "$out" | grep -c .) lines)"
echo
[ -z "$out" ] && echo "## verdict: the two dist trees are identical, file for file and byte for byte" || echo "## verdict: THE DIST TREES DIFFER"
[ -z "$out" ]
