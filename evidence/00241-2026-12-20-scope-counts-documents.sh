#!/usr/bin/env bash
# Read-only checks at the head against the base: what the commit touches, that the renamed method
# moved without a change to handler or schema, that copy_sheet is untouched, that regenerating the
# counted documents changes nothing, and that statements the changed documents make hold.
# Usage: scope-counts-documents.sh <head checkout, installed> <base commit> <Google served tools/list json>
cd "$1" || exit 2
b="$2"; G="$3"
h=$(git rev-parse HEAD)
echo "# Scope, renames, counts, and document statements at $h against base $b"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ); bun $(bun --version)"

echo; echo "## 1. What the commit touches"
echo "\$ git rev-list --count $b..$h; git merge-base --is-ancestor $b $h"
echo "commits: $(git rev-list --count "$b..$h"); base is an ancestor of the head: $(git merge-base --is-ancestor "$b" "$h" && echo yes || echo no)"
echo "\$ git diff -M --stat $b..$h | tail -1"
git diff -M --stat "$b..$h" | tail -1
echo "\$ git diff -M --name-status $b..$h"
git diff -M --name-status "$b..$h"
echo "\$ git diff --name-only $b..$h | grep -v -e '^src/sheets/' -e '^README.md\$' -e '^ADOPTING.md\$'   (paths outside the Sheets service and the two counted root documents)"
d=$(git diff --name-only "$b..$h" | grep -v -e '^src/sheets/' -e '^README.md$' -e '^ADOPTING.md$'); echo "${d:-(none)}"
echo "\$ git diff -M --name-status $b..$h -- src/sheets/methods src/sheets/entities src/sheets/lib src/lib src/auth   (REST methods, entities, projections, and shared code)"
git diff -M --name-status "$b..$h" -- src/sheets/methods src/sheets/entities src/sheets/lib src/lib src/auth

echo; echo "## 2. The renamed method: handler and schema are the same blobs at the base and at the head; copy_sheet is the same tree"
for f in handler.ts schema.ts; do
  ob=$(git rev-parse "$b:src/sheets/methods/insert_dimension/$f"); nb=$(git rev-parse "$h:src/sheets/methods/rest_insert_dimension/$f")
  echo "$([ "$ob" = "$nb" ] && echo PASS || echo FAIL)  methods/insert_dimension/$f $ob = methods/rest_insert_dimension/$f $nb"
done
echo "\$ git diff -M $b..$h -- src/sheets/methods/insert_dimension src/sheets/methods/rest_insert_dimension | grep '^[-+][^-+]'"
git diff -M "$b..$h" -- src/sheets/methods/insert_dimension src/sheets/methods/rest_insert_dimension | grep '^[-+][^-+]'
echo "base folder methods/insert_dimension at the head: $(git ls-tree -r --name-only "$h" src/sheets/methods/insert_dimension/ | wc -l) files"
ot=$(git rev-parse "$b:src/sheets/methods/copy_sheet"); nt=$(git rev-parse "$h:src/sheets/methods/copy_sheet")
echo "$([ "$ot" = "$nt" ] && echo PASS || echo FAIL)  methods/copy_sheet tree $ot (base) = $nt (head)"
echo "\$ git diff $b..$h -- src/sheets/methods/registry.ts | grep '^[-+][^-+]'"
git diff "$b..$h" -- src/sheets/methods/registry.ts | grep '^[-+][^-+]'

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
console.log('methods registry:', Object.keys(methods).length, 'names; holds insert_dimension:', 'insert_dimension' in methods, '; holds rest_insert_dimension:', 'rest_insert_dimension' in methods, '; holds copy_sheet:', 'copy_sheet' in methods, '; holds copy_sheet_to_another_spreadsheet:', 'copy_sheet_to_another_spreadsheet' in methods);
console.log('service operations:', Object.keys(service.operations).length, '; distinct:', new Set(Object.keys(service.operations)).size);
console.log('counts:', JSON.stringify(Object.fromEntries(Object.entries(counts).filter(([k]) => /^(suite|sheets)\./.test(k)))));
"
echo '$ grep -c "MCP Tool\|REST Method" src/sheets/CAPABILITIES.md   (rows by source)'
echo "MCP Tool rows: $(grep -c '| MCP Tool |' src/sheets/CAPABILITIES.md); REST Method rows: $(grep -c '| REST Method |' src/sheets/CAPABILITIES.md)"
echo '$ grep -o "^| \[`[a-z_]*`\]" src/sheets/CAPABILITIES.md | grep -E "insert_dimension|copy_sheet"'
grep -o '^| \[`[a-z_]*`\]([^)]*)' src/sheets/CAPABILITIES.md | grep -E 'insert_dimension|copy_sheet'

echo; echo "## 4. Document statements"
echo '### "6 of the nine GA tools"'
jq -c '[.result.tools[].name] | {count: length, names: .}' "$G"
echo '$ grep -n "of the nine GA tools" src/sheets/COVERAGE.md'
grep -n 'of the nine GA tools' src/sheets/COVERAGE.md | cut -c1-260
echo '### The wire migration table: Served rows are tools with a rest_ method; Planned rows still serve the REST method under the GA name'
echo '$ grep -n "^| `" src/sheets/COVERAGE.md | grep -E "\| (Served|Planned) \|" | cut -d"|" -f1-4'
grep -n '^| `' src/sheets/COVERAGE.md | grep -E '\| (Served|Planned) \|' | cut -d'|' -f1-4
bun -e "
const { readFileSync } = await import('node:fs');
const { tools } = await import('./src/sheets/tools/registry.ts');
const { methods } = await import('./src/sheets/methods/registry.ts');
const rows = readFileSync('src/sheets/COVERAGE.md', 'utf8').split('\n').map((l) => l.match(/^\| \`([a-z_]+)\` \| \`(rest_[a-z_]+)\` \| (Served|Planned) \|/)).filter(Boolean);
for (const [, name, rest, status] of rows) {
  const ok = status === 'Served' ? name in tools && !(name in methods) && rest in methods : name in methods && !(name in tools) && !(rest in methods);
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + ' is ' + status + ': in tools ' + (name in tools) + ', in methods ' + (name in methods) + ', ' + rest + ' in methods ' + (rest in methods));
}
console.log('rows read from the table: ' + rows.length);
"
echo '### The annotation table rows for the two tools and their REST counterparts'
grep -n '^| \[`\(insert_dimension\|copy_sheet_to_another_spreadsheet\|update_spreadsheet\)`' src/sheets/COVERAGE.md | sed 's/(https[^)]*)//' | cut -c1-200
echo '### Relative links and anchors the changed text adds'
echo '$ links in the lines the commit adds to COVERAGE.md and README.md of the service, each checked for a file at the head'
git diff "$b..$h" -- src/sheets/COVERAGE.md src/sheets/README.md | grep '^+' | grep -o '](\(\.\./\|\./\)\?[A-Za-z_./-]*\.\(ts\|md\)[^)]*)' | sort -u | while read -r l; do p=${l#](}; p=${p%)}; f=${p%%#*}; [ -f "src/sheets/$f" ] && echo "exists: $p" || echo "MISSING: $p"; done
echo '$ grep -n "^#\{1,3\} " src/sheets/COVERAGE.md | grep -i "wire migration\|planned sheets\|insert_dimension"'
grep -n '^#\{1,3\} ' src/sheets/COVERAGE.md | grep -i 'wire migration\|planned sheets\|insert_dimension'
echo '$ anchors in the lines the commit adds'
git diff "$b..$h" -- src/sheets/COVERAGE.md src/sheets/README.md | grep '^+' | grep -o '([A-Za-z./]*#[a-z0-9-]*)' | sort | uniq -c
echo '### The enum policy the tool cites (EXTENDING.md)'
grep -n -A3 '^\*\*Enum policy\.\*\*' EXTENDING.md | cut -c1-200
echo '### The issue the pending observations cite'
gh issue view 461 -R simiancraft/google-mcp-suite --json number,state,title
echo '### Mentions of insert_dimension that could still mean the REST method (tracked files, CHANGELOG.md aside)'
echo '$ git grep -nE "\binsert_dimension\b" -- . ":!CHANGELOG.md" ":!src/sheets/tools" ":!src/sheets/service.test.ts" ":!src/sheets/COVERAGE.md" ":!src/sheets/CAPABILITIES.md" ":!src/sheets/operations.test.ts" | grep -v "rest_insert_dimension" | cut -c1-240'
git grep -nE '\binsert_dimension\b' -- . ':!CHANGELOG.md' ':!src/sheets/tools' ':!src/sheets/service.test.ts' ':!src/sheets/COVERAGE.md' ':!src/sheets/CAPABILITIES.md' ':!src/sheets/operations.test.ts' | grep -v 'rest_insert_dimension' | cut -c1-240
echo '$ git grep -n "methods/insert_dimension"   (paths to the folder that moved)'
r=$(git grep -n 'methods/insert_dimension' -- . ':!CHANGELOG.md'); echo "${r:-(none)}"
echo; echo "tracked changes after: $(git status --porcelain | wc -l)"
