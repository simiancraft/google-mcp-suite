#!/usr/bin/env bash
# src/auth/oauth-flow.test.ts binds fixed local ports. This shows what it does
# alone and when two checkouts of the same commit run it at the same moment.
# Usage: A=<checkout of the head> B=<a second checkout of the head> ./oauth-flow-port-collision.sh
set -u
A=${A:?}; B=${B:?}
W=$(mktemp -d)
summary() { grep -E '^ *[0-9]+ (pass|fail)$' "$1" | tr -s ' ' | tr '\n' ';'; }
echo "# src/auth/oauth-flow.test.ts alone, and in two checkouts at once"
echo "# head: $(git -C "$A" rev-parse HEAD) (both checkouts: $(git -C "$B" rev-parse HEAD))"
echo "# bun: $(bun --version)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# fixed ports the file passes to runAuthFlow: $(grep -oE 'port: [0-9]+' "$A/src/auth/oauth-flow.test.ts" | grep -oE '[0-9]+' | sort -n | tr '\n' ' ')"
echo "# this branch's diff against origin/main touches src/auth/: $(git -C "$A" diff --name-only origin/main...HEAD -- src/auth | wc -l) file(s)"
echo
for i in 1 2 3; do
  (cd "$A" && bun test src/auth/oauth-flow.test.ts > "$W/alone.txt" 2>&1)
  echo "alone, run $i: $(summary "$W/alone.txt")"
done
echo
for i in 1 2 3; do
  (cd "$A" && bun test src/auth/oauth-flow.test.ts > "$W/a.txt" 2>&1) &
  (cd "$B" && bun test src/auth/oauth-flow.test.ts > "$W/b.txt" 2>&1) &
  wait
  for f in a b; do
    echo "two at once, run $i, checkout $f: $(summary "$W/$f.txt") EADDRINUSE mentions: $(grep -c EADDRINUSE "$W/$f.txt")"
    grep -E '^\(fail\)' "$W/$f.txt" | sed -E 's/ \[[0-9.]+ms\]$//; s/^/    /'
  done
done
