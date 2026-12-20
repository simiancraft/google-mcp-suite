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
echo "\$ git rev-list --count $b..$h; git merge-base $b $h"
git rev-list --count "$b..$h"; git merge-base "$b" "$h"
echo "\$ git diff -M --stat $b..$h | tail -1"
git diff -M --stat "$b..$h" | tail -1
echo "\$ git diff -M --name-status $b..$h"
git diff -M --name-status "$b..$h"
echo "\$ git diff --name-only $b..$h | grep -v -e '^src/sheets/' -e '^README.md\$' -e '^ADOPTING.md\$'   (paths outside the Sheets service and the two counted root documents)"
d=$(git diff --name-only "$b..$h" | grep -v -e '^src/sheets/' -e '^README.md$' -e '^ADOPTING.md$'); echo "${d:-(none)}"
echo "\$ git diff -M --name-status $b..$h -- src/sheets/methods src/sheets/entities src/sheets/lib src/lib src/auth   (REST methods, entities, projections, and the shared layers)"
git diff -M --name-status "$b..$h" -- src/sheets/methods src/sheets/entities src/sheets/lib src/lib src/auth

echo; echo "## 2. The two renamed methods: handler and schema are the same blobs at the base and at the head"
for pair in append_values:rest_append_values batch_clear_values:rest_batch_clear_values; do
  old=${pair%%:*}; new=${pair##*:}
  for f in handler.ts schema.ts; do
    ob=$(git rev-parse "$b:src/sheets/methods/$old/$f"); nb=$(git rev-parse "$h:src/sheets/methods/$new/$f")
    echo "$([ "$ob" = "$nb" ] && echo PASS || echo FAIL)  methods/$old/$f $ob = methods/$new/$f $nb"
  done
  echo "\$ git diff -M $b..$h -- methods/$old methods/$new | grep '^[-+][^-+]'   (every changed line of index.ts and handler.test.ts)"
  git diff -M "$b..$h" -- "src/sheets/methods/$old/index.ts" "src/sheets/methods/$new/index.ts" "src/sheets/methods/$old/handler.test.ts" "src/sheets/methods/$new/handler.test.ts" | grep '^[-+][^-+]'
  echo "base folder methods/$old at the head: $(git ls-tree -r --name-only "$h" "src/sheets/methods/$old/" | wc -l) files"
done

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
echo "\$ the same markers at the base, README.md only"
git show "$b:README.md" | grep -o '[0-9]*<!-- count:\(suite\|sheets\)\.[a-z]* -->' | sort | uniq -c
echo '$ bun -e (registries)'
bun -e "
const { tools } = await import('./src/sheets/tools/registry.ts');
const { methods } = await import('./src/sheets/methods/registry.ts');
const { service } = await import('./src/sheets/service.ts');
const { counts } = await import('./src/suite/counts.ts');
console.log('tools registry:', JSON.stringify(Object.keys(tools)));
console.log('methods registry:', Object.keys(methods).length, 'names; holds append_values:', 'append_values' in methods, '; holds batch_clear_values:', 'batch_clear_values' in methods, '; holds rest_append_values:', 'rest_append_values' in methods, '; holds rest_batch_clear_values:', 'rest_batch_clear_values' in methods);
console.log('service operations:', Object.keys(service.operations).length, '; distinct:', new Set(Object.keys(service.operations)).size);
console.log('counts:', JSON.stringify(Object.fromEntries(Object.entries(counts).filter(([k]) => /^(suite|sheets)\./.test(k)))));
"
echo "MCP Tool rows in src/sheets/CAPABILITIES.md: $(grep -c '| MCP Tool |' src/sheets/CAPABILITIES.md); REST Method rows: $(grep -c '| REST Method |' src/sheets/CAPABILITIES.md)"
echo '$ grep -n "append_values\|batch_clear_values" src/sheets/CAPABILITIES.md | cut -c1-150'
grep -n 'append_values\|batch_clear_values`' src/sheets/CAPABILITIES.md | cut -c1-150

echo; echo "## 4. Document statements"
echo '### "6 of the nine GA tools"'
jq -c '[.result.tools[].name] | {count: length, names: .}' "$G"
echo '$ grep -n "of the nine GA tools" src/sheets/COVERAGE.md'
grep -n -A1 'of the nine GA tools' src/sheets/COVERAGE.md | cut -c1-220
echo '### The wire migration table: Served rows are tools with a rest_ method; Planned rows still serve the REST method under the GA name'
grep -n '^| `' src/sheets/COVERAGE.md | grep -E '\| (Served|Planned) \|' | cut -d'|' -f1-4
bun -e "
const { readFileSync } = await import('node:fs');
const { tools } = await import('./src/sheets/tools/registry.ts');
const { methods } = await import('./src/sheets/methods/registry.ts');
const rows = readFileSync('src/sheets/COVERAGE.md', 'utf8').split('\n').map((l) => l.match(/^\| \`([a-z_]+)\` \| \`(rest_[a-z_]+)\` \| (Served|Planned) \|/)).filter(Boolean);
console.log('rows read from the table:', rows.length);
for (const [, name, rest, status] of rows) {
  const ok = status === 'Served' ? name in tools && !(name in methods) && rest in methods : name in methods && !(name in tools) && !(rest in methods);
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + ' is ' + status + ': in tools ' + (name in tools) + ', in methods ' + (name in methods) + ', ' + rest + ' in methods ' + (rest in methods));
}
"
echo '### The annotation table rows for the two tools and their REST counterparts, beside the served hints'
grep -n '^| \[`\(append_values\|batch_clear_values\)`' src/sheets/COVERAGE.md | sed 's/(https[^)]*)//' | cut -c1-200
bun -e "
const { service } = await import('./src/sheets/service.ts');
const q = (n) => ['readOnlyHint','destructiveHint','idempotentHint','openWorldHint'].map((k) => service.operations[n].annotations[k] ? 'T' : 'F').join(' ');
for (const n of ['append_values','rest_append_values','batch_clear_values','rest_batch_clear_values']) console.log(n + ': ' + q(n));
"
echo '### The destructive set named in src/sheets/README.md against the registries'
bun -e "
const { readFileSync } = await import('node:fs');
const { service } = await import('./src/sheets/service.ts');
const text = readFileSync('src/sheets/README.md', 'utf8');
const start = text.indexOf('The destructive set is');
const para = text.slice(start, text.indexOf('\n\n', start));
const named = [...new Set([...para.matchAll(/\`([a-z_]+)\`/g)].map((m) => m[1]))].sort();
const real = Object.entries(service.operations).filter(([, o]) => o.annotations.destructiveHint).map(([n]) => n).sort();
console.log('named in the paragraph:', named.length, '; destructive in the registries:', real.length);
console.log('named but not destructive:', JSON.stringify(named.filter((n) => !real.includes(n))), '; destructive but not named:', JSON.stringify(real.filter((n) => !named.includes(n))));
"
echo '### Relative links and anchors the changed text adds'
for f in src/sheets/tools/append_values/handler.ts src/sheets/tools/batch_clear_values/handler.ts src/sheets/tools/registry.ts src/sheets/methods/registry.ts src/sheets/operations.test.ts; do [ -f "$f" ] && echo "exists: $f" || echo "MISSING: $f"; done
echo '$ anchors in the lines the commit adds to COVERAGE.md and the service README.md, and the headings they point at'
git diff "$b..$h" -- src/sheets/COVERAGE.md src/sheets/README.md | grep '^+' | grep -o '([A-Za-z./_]*#[a-z0-9-]*)' | sort | uniq -c
grep -n '^#\{1,3\} ' src/sheets/COVERAGE.md | grep -i 'wire migration\|planned sheets\|append_values'
echo '### The issue the pending observations cite'
gh issue view 461 -R simiancraft/google-mcp-suite --json number,state,title
echo '### Every remaining mention of the two reused names outside the tool folders, the pins, and the generated or migration documents (tracked files, CHANGELOG.md aside)'
echo '$ git grep -nE "\b(append_values|batch_clear_values)\b" -- . ":!CHANGELOG.md" ":!src/sheets/tools" ":!src/sheets/service.test.ts" ":!src/sheets/COVERAGE.md" ":!src/sheets/CAPABILITIES.md" ":!src/sheets/operations.test.ts" | grep -vE "rest_(append|batch_clear)_values|batch_clear_values_by_data_filter" | cut -c1-260'
git grep -nE '\b(append_values|batch_clear_values)\b' -- . ':!CHANGELOG.md' ':!src/sheets/tools' ':!src/sheets/service.test.ts' ':!src/sheets/COVERAGE.md' ':!src/sheets/CAPABILITIES.md' ':!src/sheets/operations.test.ts' | grep -vE 'rest_(append|batch_clear)_values|batch_clear_values_by_data_filter' | cut -c1-260
echo '$ the same grep, lines that also name a rest_ form or the data-filter clear, with those names removed first'
git grep -nE '\b(append_values|batch_clear_values)\b' -- . ':!CHANGELOG.md' ':!src/sheets/tools' ':!src/sheets/service.test.ts' ':!src/sheets/COVERAGE.md' ':!src/sheets/CAPABILITIES.md' ':!src/sheets/operations.test.ts' | grep -E 'rest_(append|batch_clear)_values|batch_clear_values_by_data_filter' | sed -E 's/rest_(append|batch_clear)_values//g; s/batch_clear_values_by_data_filter//g' | grep -E '\b(append_values|batch_clear_values)\b' | cut -c1-260
echo; echo "tracked changes after: $(git status --porcelain | wc -l)"
