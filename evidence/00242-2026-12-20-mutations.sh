#!/usr/bin/env bash
# Each mutation is applied to a scratch checkout of the commit under proof, the issue's focused
# test command is run, and the checkout is restored before the next one. Nothing is committed.
# Usage: mutations.sh <scratch checkout, installed and built> <base checkout, installed and built>
base="$2"
cd "$1" || exit 2
echo "# Mutations at $(git rev-parse HEAD)"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ); bun $(bun --version)"
echo "tracked changes before: $(git status --porcelain | wc -l)"
T="bun test src/sheets src/suite/counts.test.ts"
killed=0; survived=0; inert=0
run() { # label, expectation (pass|fail)
  local label="$1" expect="$2"
  echo; echo "## $label"
  if [ -n "$(git status --porcelain)" ]; then echo "mutation:"; git diff --unified=0 | grep -E '^(\+\+\+|[-+][^-+])' ; else echo "mutation: (none)"; [ "$expect" = fail ] && { echo "NOT APPLIED: the edit matched nothing"; inert=$((inert+1)); return; }; fi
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
A=src/sheets/tools/append_values
C=src/sheets/tools/batch_clear_values

run "0. Unmutated" pass

perl -pi -e "s/valueInputOption: 'RAW'/valueInputOption: 'USER_ENTERED'/" $A/handler.ts
run "1. append_values sends USER_ENTERED" fail

perl -pi -e "s/    valueInputOption: 'RAW',/    valueInputOption: 'RAW',\n    insertDataOption: 'INSERT_ROWS',/" $A/handler.ts
run "2. append_values sends an insertion option" fail

perl -pi -e "s/    valueInputOption: 'RAW',/    valueInputOption: 'RAW',\n    includeValuesInResponse: true,/" $A/handler.ts
run "3. append_values asks for the appended values back" fail

perl -pi -e "s/requestBody: \{ values \}/requestBody: { values, majorDimension: 'COLUMNS' }/" $A/handler.ts
run "4. append_values sends the grid by column" fail

perl -pi -e "s/return \{ content: \{ \.\.\.data \} \};/return { ...data } as never;/" $A/handler.ts
run "5. append_values returns the response at the top level, not under content" fail

perl -pi -e "s/  input: z\.strictObject\(/  input: z.object(/" $A/schema.ts
run "6. append_values input no longer strict (valueInputOption would be dropped silently)" fail

perl -pi -e "s/\.array\(z\.array\(CellValue\)\)/.array(z.array(z.unknown()))/" $A/schema.ts
run "7. append_values accepts any JSON value in a cell" fail

perl -pi -e "s/requestBody: \{ ranges \}/requestBody: { ranges: ranges.slice(0, 1) }/" $C/handler.ts
run "8. batch_clear_values sends only the first range" fail

perl -pi -e "s/requestBody: \{ ranges \}/requestBody: { ranges: [...ranges].reverse() }/" $C/handler.ts
run "9. batch_clear_values sends the ranges in reverse order" fail

perl -pi -e "s/return \{ content: \{ \.\.\.data \} \};/return { ...data } as never;/" $C/handler.ts
run "10. batch_clear_values returns the response at the top level, not under content" fail

perl -pi -e "s/  input: z\.strictObject\(/  input: z.object(/" $C/schema.ts
run "11. batch_clear_values input no longer strict" fail

perl -pi -e "s/ranges: z\.array\(z\.string\(\)\)\.describe/ranges: z.array(z.string()).min(1).describe/" $C/schema.ts
run "12. batch_clear_values refuses an empty ranges list, as the method does" fail

for hint in "destructiveHint: false/destructiveHint: true" "idempotentHint: false/idempotentHint: true" "openWorldHint: true/openWorldHint: false" "readOnlyHint: false/readOnlyHint: true"; do
  perl -pi -e "s/$hint/" $A/index.ts
  run "13. append_values hint flipped: ${hint#*/}" fail
done
for hint in "destructiveHint: false/destructiveHint: true" "idempotentHint: false/idempotentHint: true" "openWorldHint: true/openWorldHint: false" "readOnlyHint: false/readOnlyHint: true"; do
  perl -pi -e "s/$hint/" $C/index.ts
  run "14. batch_clear_values hint flipped: ${hint#*/}" fail
done

perl -pi -e "s/tools_list\/append_values'/tools_list\/batch_clear_values'/" $A/index.ts
run "15. append_values cites the batch_clear_values page as its source" fail

perl -pi -e "s/tools_list\/batch_clear_values'/tools_list\/append_values'/" $C/index.ts
run "16. batch_clear_values cites the append_values page as its source" fail

perl -pi -e "s/'Appends values to a spreadsheet\.'/'Appends values.'/" $A/index.ts
run "17. Words dropped from the append_values description" fail

perl -pi -e "s/'Clears one or more ranges of values from a spreadsheet\.'/'Clears ranges of values from a spreadsheet.'/" $C/index.ts
run "18. Words dropped from the batch_clear_values description" fail

perl -0pi -e "s/\n  append_values,\n/\n/; s/import \{ append_values \} from '\.\/append_values\/index\.js';\n//" src/sheets/tools/registry.ts
run "19. append_values not registered" fail

perl -0pi -e "s/\n  batch_clear_values,\n/\n/; s/import \{ batch_clear_values \} from '\.\/batch_clear_values\/index\.js';\n//" src/sheets/tools/registry.ts
run "20. batch_clear_values not registered" fail

perl -0pi -e "s/\n  batch_clear_values,\n  append_values,\n/\n  append_values,\n  batch_clear_values,\n/" src/sheets/tools/registry.ts
run "21. The two tools registered out of Google's order" fail

perl -0pi -e "s/\n  rest_append_values,\n/\n  append_values: rest_append_values,\n/" src/sheets/methods/registry.ts
run "22. The REST append registered under append_values again (a duplicate wire name)" fail

perl -0pi -e "s/\n  rest_batch_clear_values,\n/\n  batch_clear_values: rest_batch_clear_values,\n/" src/sheets/methods/registry.ts
run "23. The REST clear registered under batch_clear_values again (a duplicate wire name)" fail

perl -0pi -e "s/\n  rest_append_values,\n/\n  rest_append_values,\n  put_append_values: rest_append_values,\n/" src/sheets/methods/registry.ts
run "24. An 83rd method registered" fail

perl -pi -e "s/openWorldHint: false/openWorldHint: true/" src/sheets/methods/rest_append_values/index.ts
run "25. rest_append_values takes the tool's open-world hint" fail

perl -pi -e "s/destructiveHint: true/destructiveHint: false/" src/sheets/methods/rest_batch_clear_values/index.ts
run "26. rest_batch_clear_values loses the destructive hint" fail

perl -pi -e "s/idempotentHint: true/idempotentHint: false/" src/sheets/methods/rest_batch_clear_values/index.ts
run "27. rest_batch_clear_values takes the tool's non-idempotent hint" fail

perl -0pi -e "s/\n      \.min\(1\)//" src/sheets/methods/rest_batch_clear_values/schema.ts
run "28. rest_batch_clear_values accepts an empty ranges list" fail

perl -pi -e "s/update_formulas, batch_clear_values, and append_values'/and update_formulas'/" src/sheets/instructions.ts
run "29. The served instructions do not list the two tools among Google's" fail

echo; echo "## Reference for 29: the wider suite on the same edit, and the same kind of edit at the base"
perl -pi -e "s/update_formulas, batch_clear_values, and append_values'/and update_formulas'/" src/sheets/instructions.ts
W="bun test src/lib src/suite src/host src/doctor src/sheets"
echo "\$ $W   (every test folder that reads a service definition; src/auth and the other services left out)"
$W 2>&1 | grep -E '^\(fail\)|^ *[0-9]+ (pass|fail)$|^Ran ' | sed -E 's/ \[[0-9.]+m?s\]//' | sort -u | head -20
echo "[exit ${PIPESTATUS[0]}]"
git checkout -q -- .
( cd "$base" || exit 2
  echo "at the base $(git rev-parse HEAD), tracked changes before: $(git status --porcelain | wc -l)"
  perl -pi -e "s/tools: 'get_values, update_spreadsheet, update_values, and update_formulas'/tools: 'get_values, update_spreadsheet, and update_values'/" src/sheets/instructions.ts
  echo "mutation:"; git diff --unified=0 | grep -E '^(\+\+\+|[-+][^-+])'
  echo "\$ $T"
  $T 2>&1 | grep -E '^\(fail\)|^ *[0-9]+ (pass|fail)$|^Ran ' | sed -E 's/ \[[0-9.]+m?s\]//' | sort -u | head -20
  echo "[exit ${PIPESTATUS[0]}]"
  git checkout -q -- .
  echo "tracked changes after, base: $(git status --porcelain | wc -l)" )

echo; echo "tracked changes after: $(git status --porcelain | wc -l)"
echo "mutations killed: $killed; survived: $survived; not applied: $inert"
[ $survived -eq 0 ] && [ $inert -eq 0 ]
