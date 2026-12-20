#!/usr/bin/env bash
# Read-only checks at the head against the base: what the commit touches, that the two renamed
# methods moved without a change to handler or schema, that regenerating the counted documents
# changes nothing, and that statements the changed documents make hold.
# Usage: scope-counts-documents.sh <head checkout, installed> <base commit> <Google served tools/list json>
cd "$1" || exit 2
b="$2"; G="$3"
h=$(git rev-parse HEAD)
echo "# Scope, renames, counts, and document statements at $h against base $b"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ); bun $(bun --version)"

echo; echo "## 1. What the commit touches"
echo "\$ git diff -M --stat $b..$h | tail -1"
git diff -M --stat "$b..$h" | tail -1
echo "\$ git diff -M --name-status $b..$h"
git diff -M --name-status "$b..$h"
echo "\$ git diff --name-only $b..$h | grep -v -e '^src/sheets/' -e '^README.md\$' -e '^ADOPTING.md\$'   (paths outside the Sheets service and the two counted root documents)"
d=$(git diff --name-only "$b..$h" | grep -v -e '^src/sheets/' -e '^README.md$' -e '^ADOPTING.md$'); echo "${d:-(none)}"
echo "\$ git diff -M --name-status $b..$h -- src/sheets/methods src/sheets/entities src/sheets/lib   (REST methods, entities, and projections)"
git diff -M --name-status "$b..$h" -- src/sheets/methods src/sheets/entities src/sheets/lib

echo; echo "## 2. The two renamed methods: handler and schema are the same blobs at the base and at the head"
for pair in get_values:rest_get_values update_values:rest_update_values; do
  old=${pair%%:*}; new=${pair##*:}
  for f in handler.ts schema.ts; do
    ob=$(git rev-parse "$b:src/sheets/methods/$old/$f"); nb=$(git rev-parse "$h:src/sheets/methods/$new/$f")
    echo "$([ "$ob" = "$nb" ] && echo PASS || echo FAIL)  methods/$old/$f $ob = methods/$new/$f $nb"
  done
  echo "\$ git diff $b..$h -- src/sheets/methods/$old/index.ts src/sheets/methods/$new/index.ts src/sheets/methods/$old/handler.test.ts src/sheets/methods/$new/handler.test.ts | grep '^[-+][^-+]'"
  git diff -M "$b..$h" -- "src/sheets/methods/$old/index.ts" "src/sheets/methods/$new/index.ts" "src/sheets/methods/$old/handler.test.ts" "src/sheets/methods/$new/handler.test.ts" | grep '^[-+][^-+]'
  echo "base folder methods/$old at the head: $(git ls-tree -r --name-only "$h" "src/sheets/methods/$old/" | wc -l) files"
done
echo "\$ git diff $b..$h -- src/sheets/entities src/sheets/methods/find_replace | grep '^[-+][^-+]'   (the two other method-side edits: comments)"
git diff "$b..$h" -- src/sheets/entities src/sheets/methods/find_replace | grep '^[-+][^-+]'

echo; echo "## 3. Counts and regeneration"
files="src/*/CAPABILITIES.md README.md ADOPTING.md src/sheets/README.md src/sheets/COVERAGE.md"
before=$(sha256sum $files)
echo '$ bun run capabilities'
bun run capabilities 2>&1 | grep -v '^\$'; echo "[exit ${PIPESTATUS[0]}]"
echo '$ sha256sum src/*/CAPABILITIES.md README.md ADOPTING.md src/sheets/README.md src/sheets/COVERAGE.md   (after regeneration, diffed against before)'
d=$(diff <(echo "$before") <(sha256sum $files)); echo "${d:-(identical)}"
echo '$ git status --porcelain   (after regeneration)'
s=$(git status --porcelain); echo "${s:-(clean)}"
echo '$ grep -o "[0-9]*<!-- count:\(suite\|sheets\)\.[a-z]* -->" README.md ADOPTING.md src/sheets/README.md src/sheets/COVERAGE.md | cut -d: -f2- | sort | uniq -c'
grep -o '[0-9]*<!-- count:\(suite\|sheets\)\.[a-z]* -->' README.md ADOPTING.md src/sheets/README.md src/sheets/COVERAGE.md | cut -d: -f2- | sort | uniq -c
echo "\$ git show $b:README.md | grep -o ... (the same markers at the base, README.md only)"
git show "$b:README.md" | grep -o '[0-9]*<!-- count:\(suite\|sheets\)\.[a-z]* -->' | sort | uniq -c
echo '$ bun -e (registries)'
bun -e "
const { tools } = await import('./src/sheets/tools/registry.ts');
const { methods } = await import('./src/sheets/methods/registry.ts');
const { service } = await import('./src/sheets/service.ts');
const { counts } = await import('./src/suite/counts.ts');
console.log('tools registry:', JSON.stringify(Object.keys(tools)));
console.log('methods registry:', Object.keys(methods).length, 'names; holds get_values:', 'get_values' in methods, '; holds update_values:', 'update_values' in methods, '; holds update_formulas:', 'update_formulas' in methods);
console.log('service operations:', Object.keys(service.operations).length, '; distinct:', new Set(Object.keys(service.operations)).size);
console.log('counts:', JSON.stringify(Object.fromEntries(Object.entries(counts).filter(([k]) => /^(suite|sheets)\./.test(k)))));
"
echo '$ grep -c "MCP Tool\|REST Method" src/sheets/CAPABILITIES.md   (rows by source)'
echo "MCP Tool rows: $(grep -c '| MCP Tool |' src/sheets/CAPABILITIES.md); REST Method rows: $(grep -c '| REST Method |' src/sheets/CAPABILITIES.md)"

echo; echo "## 4. Document statements"
echo '### "4 of the nine GA tools"'
jq -c '[.result.tools[].name] | {count: length, names: .}' "$G"
echo '$ grep -n "of the nine GA tools" src/sheets/COVERAGE.md'
grep -n 'of the nine GA tools' src/sheets/COVERAGE.md | cut -c1-220
echo '### The wire migration table: Served rows are the two renamed here; Planned rows still serve the REST method under the GA name'
echo '$ grep -n "^| `" src/sheets/COVERAGE.md | grep -E "Served|Planned" | cut -d"|" -f2-4'
grep -n '^| `' src/sheets/COVERAGE.md | grep -E '\| (Served|Planned) \|' | cut -d'|' -f1-4
bun -e "
const { tools } = await import('./src/sheets/tools/registry.ts');
const { methods } = await import('./src/sheets/methods/registry.ts');
const rows = { get_values: 'Served', get_spreadsheet: 'Planned', update_values: 'Served', append_values: 'Planned', batch_clear_values: 'Planned', insert_dimension: 'Planned' };
for (const [name, status] of Object.entries(rows)) {
  const ok = status === 'Served' ? name in tools && !(name in methods) && ('rest_' + name) in methods : name in methods && !(name in tools) && !(('rest_' + name) in methods);
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + ' is ' + status + ': in tools ' + (name in tools) + ', in methods ' + (name in methods) + ', rest_' + name + ' in methods ' + (('rest_' + name) in methods));
}
"
echo '### The annotation table rows for the three tools and their REST counterparts'
grep -n '^| \[`\(get_values\|update_values\|update_formulas\)`' src/sheets/COVERAGE.md | sed 's/(https[^)]*)//' | cut -c1-200
echo '### Relative links and anchors the changed text adds'
for f in src/sheets/tools/get_values/handler.ts src/sheets/tools/update_values/handler.ts src/sheets/tools/update_formulas/handler.ts src/sheets/tools/update_formulas/schema.ts src/sheets/tools/registry.ts src/sheets/methods/registry.ts src/sheets/operations.test.ts; do [ -f "$f" ] && echo "exists: $f" || echo "MISSING: $f"; done
echo '$ grep -n "^#\{1,3\} " src/sheets/COVERAGE.md | grep -i "wire migration\|planned sheets\|annotation comparison\|tools: mcp\|get_values"'
grep -n '^#\{1,3\} ' src/sheets/COVERAGE.md | grep -i 'wire migration\|planned sheets\|annotation comparison\|tools: mcp\|get_values'
echo '$ grep -n "(#[a-z-]*)" in the lines the commit adds to COVERAGE.md and README.md of the service'
git diff "$b..$h" -- src/sheets/COVERAGE.md src/sheets/README.md | grep '^+' | grep -o '([A-Za-z./]*#[a-z0-9-]*)' | sort | uniq -c
echo '### The issue the pending observations cite'
gh issue view 461 -R simiancraft/google-mcp-suite --json number,state,title
echo '### No mention of the two reused names still means the REST method (tracked files, CHANGELOG.md aside)'
echo '$ git grep -nE "\b(get_values|update_values)\b" -- . ":!CHANGELOG.md" ":!src/sheets/tools" ":!src/sheets/service.test.ts" ":!src/sheets/COVERAGE.md" ":!src/sheets/CAPABILITIES.md" ":!src/sheets/operations.test.ts" | grep -vE "batch_(get|update)_values|rest_(get|update)_values" | cut -c1-200'
git grep -nE '\b(get_values|update_values)\b' -- . ':!CHANGELOG.md' ':!src/sheets/tools' ':!src/sheets/service.test.ts' ':!src/sheets/COVERAGE.md' ':!src/sheets/CAPABILITIES.md' ':!src/sheets/operations.test.ts' | grep -vE 'batch_(get|update)_values|rest_(get|update)_values' | cut -c1-200
echo; echo "tracked changes after: $(git status --porcelain | wc -l)"
