#!/usr/bin/env bash
# Add-an-operation drill: for each of the ten registries, add one operation
# (an alias key for an operation the registry already imports), then measure
# what fails, what `bun run capabilities` rewrites, and what still fails.
# Runs in a scratch checkout of the head; restores the tree after each case.
set -u
D=${D:?set D to a scratch checkout of the head (git worktree add --detach <dir> <sha>; bun install --frozen-lockfile; bun run build)}
P=${P:-$(mktemp -d)}
# bun 1.4.5 (the version CI pins) must be first on PATH
cd "$D" || exit 1

fails() { # stdin: bun test output; prints "file :: test" per failure
  awk '/\.test\.ts:$/ {file=$0; sub(/:$/,"",file)} /^\(fail\)/ {t=$0; sub(/^\(fail\) /,"",t); sub(/ \[[0-9.]+ms\]$/,"",t); if (!seen[t]++) print "    " file " :: " t}'
}
summary() { grep -E '^ *[0-9]+ (pass|fail)$' | tr -s ' ' | tr '\n' ';'; }

echo "# Add-an-operation drill"
echo "# head: $(git rev-parse HEAD)"
echo "# bun: $(bun --version)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# dist/ built once at the head with bun run build (the host tests spawn node dist/host/index.js; CI builds before it tests)"
echo "# probe: one new key, zz_probe, aliasing an operation the registry already holds"
echo "# tree at start: $(git status --porcelain | wc -l) changed files"

for service in gmail calendar drive docs sheets; do
  for kind in tools methods; do
    f="src/$service/$kind/registry.ts"
    echo
    echo "## $service.$kind ($f)"
    ident=$(grep -m1 -oP '^import \{ \K\w+' "$f" || true)
    if [ -z "$ident" ]; then
      # An empty registry (Sheets tools): borrow the first method.
      ident=$(grep -m1 -oP '^import \{ \K\w+' "src/$service/methods/registry.ts")
      sed -i "1i import { $ident } from '../methods/$ident/index.js';" "$f"
      sed -i "s/= {} satisfies/= { zz_probe: $ident } satisfies/" "$f"
    elif grep -q "^} satisfies" "$f"; then
      sed -i "s/^} satisfies/  zz_probe: $ident,\n} satisfies/" "$f"
    else
      sed -i "s/= { $ident } satisfies/= { $ident, zz_probe: $ident } satisfies/" "$f"
    fi
    echo "registry diff: $(git diff -U0 -- "$f" | grep -E '^[+-][^+-]' | tr '\n' ' ')"

    out=$(bun test src/suite/counts.test.ts 2>&1)
    echo "1. bun test src/suite/counts.test.ts before regenerating: $(echo "$out" | summary)"
    echo "$out" | fails

    cap=$(bun run capabilities 2>&1); code=$?
    echo "2. bun run capabilities: exit $code; $(echo "$cap" | grep 'Wrote operation counts')"
    echo "   files changed besides the registry:"
    git status --porcelain | grep -v "$f" | sed 's/^/     /'
    echo "   marked counts rewritten (old -> new, by key, occurrences):"
    git diff -U0 -- '*.md' ':!*CAPABILITIES.md' | grep -E '^[-+][^-+]' | grep -oE '^[-+]|[0-9]+<!-- count:[a-z.]+ -->' | awk '
      /^[-+]$/ {sign=$0; next}
      {n=$0; sub(/<!--.*/,"",n); k=$0; sub(/.*count:/,"",k); sub(/ -->/,"",k);
       if (sign=="-") { oldc[k]=n; seen[k]++ } else newc[k]=n }
      END { for (k in seen) if (oldc[k]!=newc[k]) printf "     %-22s %s -> %s (x%d)\n", k, oldc[k], newc[k], seen[k] }' | sort
    echo "   changed lines in those documents that are not explained by a marked count: $(git diff -U0 -- '*.md' ':!*CAPABILITIES.md' | grep -E '^[-+][^-+]' | sed -E 's/[0-9]+(<!-- count:[a-z.]+ -->)/N\1/g' | sed -E 's/^[-+]//' | sort | uniq -u | wc -l)"

    out=$(bun test src/suite/counts.test.ts 2>&1)
    echo "3. bun test src/suite/counts.test.ts after regenerating: $(echo "$out" | summary)"

    out=$(bun test 2>&1)
    echo "4. bun test (whole suite) after regenerating, no hand edit: $(echo "$out" | summary)"
    echo "$out" | fails

    t="src/$service/operations.test.ts"
    if [ "$kind" = methods ]; then
      perl -0pi -e 's/(counts: \{[^}]*methods: )(\d+)/$1.($2+1)/e' "$t"
    else
      perl -0pi -e 's/(counts: \{ tools: )(\d+)/$1.($2+1)/e' "$t"
    fi
    sed -i "s/'$ident',/'$ident', 'zz_probe',/g; s/'$ident'\]/'$ident', 'zz_probe']/g" "$t"
    out=$(bun test 2>&1)
    echo "5. bun test after hand-editing only $t (pinned count +1; zz_probe added to each pinned hint set that names $ident): $(echo "$out" | summary)"
    echo "$out" | fails

    git checkout -q -- . && echo "restored: $(git status --porcelain | wc -l) changed files"
  done
done
