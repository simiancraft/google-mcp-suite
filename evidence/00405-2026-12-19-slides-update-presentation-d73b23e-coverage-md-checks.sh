#!/usr/bin/env bash
# Re-check the facts src/slides/COVERAGE.md states. Run from the repository root.
set -u
echo "# head: $(git rev-parse HEAD)"
echo; echo "== relative links in src/slides/COVERAGE.md resolve"
for l in $(grep -oE '\]\(([^)h][^)]*)\)' src/slides/COVERAGE.md | sed -E 's/^\]\(//; s/\)$//' | sort -u); do
  [ -e "src/slides/$l" ] && echo "ok       $l" || echo "MISSING  $l"
done
echo; echo "== external links answer"
for u in $(grep -oE 'https://[^ )`]+' src/slides/COVERAGE.md | sort -u); do
  printf '%s  %s\n' "$(curl -s -o /dev/null -L -A 'Mozilla/5.0' -w '%{http_code}' "$u")" "$u"
done
echo; echo "== the Slides toolset's tools (update_presentation is the only write)"
curl -sL -A 'Mozilla/5.0' 'https://developers.google.com/workspace/slides/api/reference/mcp' | grep -o -E 'tools_list/[a-z_]+' | sort -u
echo; echo "== Google's Sheets update_spreadsheet page: published hints"
curl -sL -A 'Mozilla/5.0' 'https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_spreadsheet' | sed -E 's/<[^>]+>/ /g' | grep -o -E 'Destructive Hint:[^<]{0,90}Open World Hint: *[^ ]+' | tr -s ' '
echo; echo "== src/sheets/COVERAGE.md row for update_spreadsheet"
grep -n '^| \[`update_spreadsheet`\]' src/sheets/COVERAGE.md
echo; echo "== EXTENDING.md rubric rows"
grep -n -E '^- (reads|creates|updates and additive|removals)' -A1 EXTENDING.md
echo; echo "== Docs insert_inline_image hints (the open-world precedent)"
grep -n -E 'Hint' src/docs/methods/insert_inline_image/index.ts
echo; echo "== server replay policy after a stale-credential reload"
grep -n -E 'readOnlyHint !== true && hints\?\.idempotentHint !== true' src/lib/server.ts
echo; echo "== duplicate wire names throw, and the Slides surface is built with mergeOperations"
grep -n 'Duplicate operation name' src/lib/operation.ts
grep -n 'mergeOperations' src/slides/service.ts
echo; echo "== no raw batchUpdate method or second update_presentation ships"
ls src/slides/methods
grep -rn -c 'batchUpdate' src/slides --include='*.ts' | grep -v ':0$'
echo; echo "== purpose-named precedents exist"
ls -d src/sheets/methods/add_sheet src/docs/methods/insert_text
echo; echo "== em or en dashes in the changed files (count)"
git diff --name-only origin/main...HEAD | xargs grep -c -P '\x{2014}|\x{2013}' | grep -v ':0$' | wc -l
