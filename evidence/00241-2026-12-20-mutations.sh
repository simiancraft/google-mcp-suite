#!/usr/bin/env bash
# Each mutation is applied to a scratch checkout of the commit under proof, the issue's focused
# test command is run, and the checkout is restored before the next one. Nothing is committed.
# Usage: mutations.sh <scratch checkout, installed and built>
cd "$1" || exit 2
echo "# Mutations at $(git rev-parse HEAD)"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ); bun $(bun --version)"
echo "tracked changes before: $(git status --porcelain | wc -l)"
T="bun test src/sheets src/suite/counts.test.ts"
killed=0; survived=0; unapplied=0
run() { # label, expectation (pass|fail)
  local label="$1" expect="$2"
  echo; echo "## $label"
  if [ -n "$(git status --porcelain)" ]; then echo "mutation:"; git diff --unified=0 | grep -E '^(\+\+\+|[-+][^-+])' ; else echo "mutation: (none)"; [ "$expect" = fail ] && { echo "NOT APPLIED"; unapplied=$((unapplied+1)); return; }; fi
  echo "\$ $T"
  $T 2>&1 | grep -vE '^\(pass\)' | grep -E '^\(fail\)|^ *[0-9]+ (pass|fail)$|^Ran |error: Duplicate|^error' | sed -E 's/ \[[0-9.]+ms\]//' | sort -u | head -40
  local code=${PIPESTATUS[0]}
  echo "[exit $code]"
  if [ "$expect" = fail ]; then
    if [ $code -ne 0 ]; then echo "KILLED"; killed=$((killed+1)); else echo "SURVIVED"; survived=$((survived+1)); fi
  else
    [ $code -eq 0 ] && echo "baseline green" || echo "BASELINE NOT GREEN"
  fi
  git checkout -q -- .
}
ID=src/sheets/tools/insert_dimension
CP=src/sheets/tools/copy_sheet_to_another_spreadsheet

run "0. Unmutated" pass

perl -pi -e "s/range: \{ sheetId, dimension, startIndex, endIndex \}/range: { sheetId, dimension, startIndex: endIndex, endIndex: startIndex }/" $ID/handler.ts
run "1. insert_dimension sends the two indexes swapped" fail

perl -0pi -e "s/\n            inheritFromBefore,\n/\n/" $ID/handler.ts
run "2. insert_dimension does not forward inheritFromBefore" fail

perl -pi -e "s/if \(endIndex <= startIndex\)/if (endIndex < startIndex)/" $ID/handler.ts
run "3. insert_dimension forwards an empty span" fail

perl -pi -e "s/if \(inheritFromBefore === true && startIndex === 0\)/if (inheritFromBefore === true \&\& startIndex < 0)/" $ID/handler.ts
run "4. insert_dimension forwards inheritFromBefore true at index 0" fail

perl -pi -e "s/return \{ content: \{ \.\.\.data \} \};/return { ...data } as never;/" $ID/handler.ts
run "5. insert_dimension returns the response at the top level, not under content" fail

perl -pi -e "s/return \{ content: \{ \.\.\.data \} \};/return { content: { ...data, status: 'OK' } };/" $ID/handler.ts
run "6. insert_dimension invents a status member" fail

perl -pi -e "s/  input: z\.strictObject\(/  input: z.object(/" $ID/schema.ts
run "7. insert_dimension input no longer strict (a range argument would be dropped silently)" fail

perl -pi -e "s/dimension: Dimension\.describe\(/dimension: z.enum(['DIMENSION_UNSPECIFIED', 'ROWS', 'COLUMNS']).describe(/" $ID/schema.ts
run "8. insert_dimension accepts DIMENSION_UNSPECIFIED" fail

perl -0pi -e "s/      \.min\(0\)\n      \.describe\('The 0-based start index/      .describe('The 0-based start index/" $ID/schema.ts
run "9. insert_dimension accepts a negative startIndex" fail

perl -0pi -e "s/      \.min\(0\)\n      \.describe\(\n        'The 0-based end index/      .describe(\n        'The 0-based end index/" $ID/schema.ts
run "10. insert_dimension accepts a negative endIndex" fail

perl -pi -e "s/openWorldHint: true/openWorldHint: false/" $ID/index.ts
run "11. insert_dimension marked closed-world" fail

perl -pi -e "s/idempotentHint: false/idempotentHint: true/" $ID/index.ts
run "12. insert_dimension marked idempotent" fail

perl -pi -e "s/tools_list\/insert_dimension'/tools_list\/update_spreadsheet'/" $ID/index.ts
run "13. insert_dimension cites another tool's page as its source" fail

perl -pi -e "s/'Inserts rows or columns in a sheet at a particular index\.'/'Inserts rows or columns in a sheet.'/" $ID/index.ts
run "14. Words dropped from the insert_dimension description" fail

perl -0pi -e "s/    spreadsheetId,\n    sheetId,\n    requestBody: \{ destinationSpreadsheetId \},/    spreadsheetId: destinationSpreadsheetId,\n    sheetId,\n    requestBody: { destinationSpreadsheetId: spreadsheetId },/" $CP/handler.ts
run "15. copy_sheet_to_another_spreadsheet swaps the source and the destination" fail

perl -pi -e "s/return \{ content: \{ \.\.\.data \} \};/return { ...data } as never;/" $CP/handler.ts
run "16. copy_sheet_to_another_spreadsheet returns the properties at the top level, not under content" fail

perl -pi -e "s/return \{ content: \{ \.\.\.data \} \};/return { content: { sheetId: data.sheetId, title: data.title, index: data.index, sheetType: data.sheetType } };/" $CP/handler.ts
run "17. copy_sheet_to_another_spreadsheet returns a curated subset, not the REST object whole" fail

perl -pi -e "s/  input: z\.strictObject\(/  input: z.object(/" $CP/schema.ts
run "18. copy_sheet_to_another_spreadsheet input no longer strict" fail

perl -pi -e "s/sheetId: z\.number\(\)\.int\(\)/sheetId: z.number()/" $CP/schema.ts
run "19. copy_sheet_to_another_spreadsheet accepts a fractional sheetId" fail

perl -pi -e "s/openWorldHint: true/openWorldHint: false/" $CP/index.ts
run "20. copy_sheet_to_another_spreadsheet marked closed-world" fail

perl -pi -e "s/destructiveHint: false/destructiveHint: true/" $CP/index.ts
run "21. copy_sheet_to_another_spreadsheet marked destructive" fail

perl -pi -e "s/tools_list\/copy_sheet_to_another_spreadsheet'/tools_list\/insert_dimension'/" $CP/index.ts
run "22. copy_sheet_to_another_spreadsheet cites another tool's page as its source" fail

perl -pi -e "s/'Copies a single sheet from a spreadsheet to another spreadsheet\.'/'Copies a sheet from a spreadsheet to another spreadsheet.'/" $CP/index.ts
run "23. One word dropped from the copy_sheet_to_another_spreadsheet description" fail

perl -0pi -e "s/\n  copy_sheet_to_another_spreadsheet,\n/\n/; s/import \{ copy_sheet_to_another_spreadsheet \} from '\.\/copy_sheet_to_another_spreadsheet\/index\.js';\n//" src/sheets/tools/registry.ts
run "24. copy_sheet_to_another_spreadsheet not registered" fail

perl -0pi -e "s/\n  insert_dimension,\n  copy_sheet_to_another_spreadsheet,\n/\n  copy_sheet_to_another_spreadsheet,\n  insert_dimension,\n/" src/sheets/tools/registry.ts
run "25. The two tools registered in the other order" fail

perl -0pi -e "s/\n  rest_insert_dimension,\n/\n  insert_dimension: rest_insert_dimension,\n/" src/sheets/methods/registry.ts
run "26. The REST insert registered under insert_dimension again (a duplicate wire name)" fail

perl -0pi -e "s/\n  rest_insert_dimension,\n/\n  rest_insert_dimension,\n  put_dimension: rest_insert_dimension,\n/" src/sheets/methods/registry.ts
run "27. An 83rd method registered" fail

perl -0pi -e "s/\n  copy_sheet,\n/\n  copy_sheet_to_another_spreadsheet: copy_sheet,\n/" src/sheets/methods/registry.ts
run "28. copy_sheet registered under the GA key (a duplicate wire name, and copy_sheet gone)" fail

perl -pi -e "s/openWorldHint: false/openWorldHint: true/" src/sheets/methods/rest_insert_dimension/index.ts
run "29. rest_insert_dimension takes the tool's open-world hint" fail

perl -pi -e "s/openWorldHint: false/openWorldHint: true/" src/sheets/methods/copy_sheet/index.ts
run "30. copy_sheet takes the tool's open-world hint" fail

perl -pi -e "s/if \(args\.range\.endIndex <= args\.range\.startIndex\)/if (args.range.endIndex < args.range.startIndex)/" src/sheets/methods/rest_insert_dimension/handler.ts
run "31. rest_insert_dimension forwards an empty span" fail

perl -pi -e "s/return \{ spreadsheetId: args\.spreadsheetId \};/return { content: { spreadsheetId: args.spreadsheetId } } as never;/" src/sheets/methods/rest_insert_dimension/handler.ts
run "32. rest_insert_dimension answers in the tool's shape" fail

perl -pi -e "s/update_formulas, insert_dimension, and copy_sheet_to_another_spreadsheet'/update_formulas, and insert_dimension'/" src/sheets/instructions.ts
run "33. The served instructions leave copy_sheet_to_another_spreadsheet out of the tool vocabulary" fail

echo; echo "tracked changes after: $(git status --porcelain | wc -l)"
echo "mutations killed: $killed; survived: $survived; not applied: $unapplied"
[ $survived -eq 0 ] && [ $unapplied -eq 0 ]
