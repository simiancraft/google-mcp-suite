#!/usr/bin/env bash
# Read-only checks of statements the changed documents make.
# Differs from 00469-2026-12-20-document-statements-at-9ceaafef.sh in section 1 only: it prints ten lines of
# the bullet, lists the issue numbers written as Markdown links with their targets, and lists the ones that are not.
# Usage: document-statements.sh <checkout> <work dir holding page.html, served-sheets.json, and the
#        update_spreadsheet tools/list entry as entry.json>
# page.html and served-sheets.json are fetched as the header of contract-vs-google.ts says.
cd "$1" || exit 2
G="$2"
echo "# Statements the changed documents make, checked read-only at $(git rev-parse HEAD)"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo
echo '## 1. content.status is recorded as pending, with #461 linked'
echo '$ grep -n "content.status\|#461\|pending observation" src/sheets/COVERAGE.md src/sheets/README.md'
grep -n 'content.status\|#461\|pending observation' src/sheets/COVERAGE.md src/sheets/README.md | cut -c1-220
echo '$ sed -n 46,55p src/sheets/COVERAGE.md'
sed -n 46,55p src/sheets/COVERAGE.md
echo '$ gh issue view 461 -R simiancraft/google-mcp-suite --json number,state,title,url'
gh issue view 461 -R simiancraft/google-mcp-suite --json number,state,title,url
echo '$ grep -o "\[#[0-9]*\]([^)]*)" src/sheets/COVERAGE.md   (issue numbers written as Markdown links in this file, and their targets)'
grep -o '\[#[0-9]*\]([^)]*)' src/sheets/COVERAGE.md
echo '$ curl -sS -o /dev/null -w "%{http_code}" <each target>   (without credentials)'
for u in $(grep -o '\[#[0-9]*\]([^)]*)' src/sheets/COVERAGE.md | sed 's/.*(\(.*\))/\1/'); do echo "$(curl -sS -o /dev/null -w '%{http_code}' "$u") $u"; done
echo '$ grep -n "#[0-9][0-9]*" src/sheets/COVERAGE.md | grep -v "\](https://github.com"   (issue numbers in this file that are not links)'
grep -n '#[0-9][0-9]*' src/sheets/COVERAGE.md | grep -v '\](https://github.com' | cut -c1-160
echo
echo '## 2. "1 of the nine GA tools": the names Google serves'
echo '$ jq (Google tools/list, fetched without credentials)'
jq -c '[.result.tools[].name] | {count: length, names: .}' "$G/served-sheets.json"
echo
echo '## 3. Shipped and planned are told apart'
echo '$ grep -n "ships\|shipped\|planned\|Planned" src/sheets/COVERAGE.md src/sheets/README.md'
grep -n 'ships\|shipped\|planned\|Planned' src/sheets/COVERAGE.md src/sheets/README.md | cut -c1-230
echo
echo '## 4. The annotation table row'
echo '$ grep -n "^| \[.update_spreadsheet" src/sheets/COVERAGE.md'
grep -n '^| \[.update_spreadsheet' src/sheets/COVERAGE.md | cut -c1-400
echo
echo '## 5. writeControl: which of Google'"'"'s sources carry it'
curl -sS 'https://sheets.googleapis.com/$discovery/rest?version=v4' -o "$G/discovery.json"
echo '$ curl -sS "https://sheets.googleapis.com/$discovery/rest?version=v4" | jq ...'
jq -c '{revision, batchUpdateRequestProperties: (.schemas.BatchUpdateSpreadsheetRequest.properties | keys), requestKinds: (.schemas.Request.properties | keys | length), keysNamingWriteControlAnywhere: ([.. | objects | keys[] | select(test("writeControl|requiredRevisionId"; "i"))] | length)}' "$G/discovery.json"
curl -sS -L -H 'accept-language: en' -o "$G/rest-batchupdate.html" https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate
echo '$ grep -c "writeControl\|requiredRevisionId"   (lines that match)'
echo "REST reference page spreadsheets.batchUpdate ($(wc -c < "$G/rest-batchupdate.html") bytes fetched): $(grep -c 'writeControl\|requiredRevisionId' "$G/rest-batchupdate.html")"
echo "MCP tool page update_spreadsheet: $(grep -c 'writeControl\|requiredRevisionId' "$G/page.html")"
echo "node_modules/@googleapis/sheets/build/v4.d.ts (installed client $(jq -r .version node_modules/@googleapis/sheets/package.json)): $(grep -c 'writeControl\|requiredRevisionId' node_modules/@googleapis/sheets/build/v4.d.ts)"
echo '$ jq (Google served tools/list, update_spreadsheet input)'
jq -c '.result.tools[] | select(.name=="update_spreadsheet") | {inputProperties: (.inputSchema.properties | keys), defs: (.inputSchema["$defs"] // {} | keys)}' "$G/served-sheets.json"
echo
echo '## 6. "The description lists the 74 request kinds of the REST Request union"'
jq -r '.description' "$G/entry.json" | sed -n 's/^- `\([A-Za-z]*\)`: .*/\1/p' | sort > "$G/kinds-described.txt"
jq -r '.schemas.Request.properties | keys[]' "$G/discovery.json" | sort > "$G/kinds-discovery.txt"
echo "kinds in the description the suite serves: $(wc -l < "$G/kinds-described.txt") ($(sort -u "$G/kinds-described.txt" | wc -l) distinct); kinds in the discovery Request union: $(wc -l < "$G/kinds-discovery.txt")"
d=$(diff "$G/kinds-described.txt" "$G/kinds-discovery.txt"); echo "difference between the two name sets: ${d:-(none)}"
echo
echo '## 7. Links the new text adds'
for f in src/sheets/tools/update_spreadsheet/handler.ts src/sheets/tools/update_spreadsheet/schema.ts src/sheets/operations.test.ts src/sheets/tools/registry.ts src/sheets/methods/registry.ts src/sheets/methods/insert_dimension/handler.ts; do [ -f "$f" ] && echo "exists: $f" || echo "MISSING: $f"; done
echo '$ grep -n "^#\{1,3\} " src/sheets/COVERAGE.md | grep -i "planned\|keep both\|annotation comparison\|tools: mcp"'
grep -n '^#\{1,3\} ' src/sheets/COVERAGE.md | grep -i 'planned\|keep both\|annotation comparison\|tools: mcp'
echo '$ grep -o "(#[a-z][a-z0-9-]*)" src/sheets/COVERAGE.md | sort | uniq -c   (in-page anchors used)'
grep -o '(#[a-z][a-z0-9-]*)' src/sheets/COVERAGE.md | sort | uniq -c
for u in https://developers.google.com/workspace/sheets/api/reference/mcp https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_spreadsheet https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate; do echo "$(curl -sS -o /dev/null -L -w '%{http_code}' -H 'accept-language: en' "$u") $u"; done
