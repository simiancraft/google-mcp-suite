#!/usr/bin/env bash
# Counts, registries, and regeneration at the head against the base. Leaves the checkout as found
# when regeneration changes nothing; prints git status so a change would show.
# Usage: counts-and-regeneration.sh <head checkout, installed> <base checkout, installed> <path to inventory.ts>
head="$1"; base="$2"; inventory="$3"
cd "$head" || exit 2
h=$(git rev-parse HEAD); b=$(git -C "$base" rev-parse HEAD)
echo "# Counts, registries, and regeneration at $h against base $b"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ); bun $(bun --version)"
echo
echo '$ bun run inventory.ts <head checkout> <base checkout>'
bun run "$inventory" "$head" "$base" 2>&1; echo "[exit $?]"
echo
echo "\$ git diff --stat $b..$h"
git diff --stat "$b..$h"
echo
echo "\$ git diff --name-only $b..$h -- src/sheets/methods src/sheets/entities src/sheets/lib src/sheets/service.ts src/sheets/tools/update_spreadsheet/handler.ts src/sheets/tools/update_spreadsheet/schema.ts src/sheets/tools/update_spreadsheet/index.ts src/lib/operation.ts src/lib/server.ts src/lib/testing   (methods, entities, the tool definition, and the shared guards)"
d=$(git diff --name-only "$b..$h" -- src/sheets/methods src/sheets/entities src/sheets/lib src/sheets/service.ts src/sheets/tools/update_spreadsheet/handler.ts src/sheets/tools/update_spreadsheet/schema.ts src/sheets/tools/update_spreadsheet/index.ts src/lib/operation.ts src/lib/server.ts src/lib/testing); echo "${d:-(none)}"
echo
files="src/*/CAPABILITIES.md README.md ADOPTING.md src/sheets/README.md src/sheets/COVERAGE.md"
echo '$ sha256sum src/*/CAPABILITIES.md README.md ADOPTING.md src/sheets/README.md src/sheets/COVERAGE.md   (before regeneration)'
before=$(sha256sum $files); echo "$before"
echo
echo '$ bun run capabilities'
bun run capabilities 2>&1; echo "[exit $?]"
echo
echo '$ sha256sum (the same files, after regeneration) | diff against before'
d=$(diff <(echo "$before") <(sha256sum $files)); echo "${d:-(identical)}"
echo
echo '$ git status --porcelain   (after regeneration)'
s=$(git status --porcelain); echo "${s:-(clean)}"
echo
echo '$ grep -o "[0-9]*<!-- count:\(suite\|sheets\)\.[a-z]* -->" README.md ADOPTING.md src/sheets/README.md src/sheets/COVERAGE.md | sort | uniq -c'
grep -o '[0-9]*<!-- count:\(suite\|sheets\)\.[a-z]* -->' README.md ADOPTING.md src/sheets/README.md src/sheets/COVERAGE.md | sort | uniq -c
