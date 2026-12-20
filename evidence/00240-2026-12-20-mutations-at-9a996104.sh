#!/usr/bin/env bash
# Each mutation is applied to a scratch checkout of the commit under proof, the issue's focused
# test command is run, and the checkout is restored before the next one. Nothing is committed.
# Usage: mutations.sh <scratch checkout, installed and built>
cd "$1" || exit 2
echo "# Mutations at $(git rev-parse HEAD)"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ); bun $(bun --version)"
echo "tracked changes before: $(git status --porcelain | wc -l)"
T="bun test src/sheets src/suite/counts.test.ts"
killed=0; survived=0
run() { # label, expectation (pass|fail)
  local label="$1" expect="$2"
  echo; echo "## $label"
  if [ -n "$(git status --porcelain)" ]; then echo "mutation:"; git diff --unified=0 | grep -E '^(\+\+\+|[-+][^-+])' ; else echo "mutation: (none)"; fi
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

run "0. Unmutated" pass

perl -pi -e "s/valueInputOption: 'RAW'/valueInputOption: 'USER_ENTERED'/" src/sheets/tools/update_values/handler.ts
run "1. update_values sends USER_ENTERED" fail

perl -pi -e "s/valueInputOption: 'USER_ENTERED'/valueInputOption: 'RAW'/" src/sheets/tools/update_formulas/handler.ts
run "2. update_formulas sends RAW" fail

perl -pi -e "s/values\.get\(\{ spreadsheetId, range \}\)/values.get({ spreadsheetId, range, majorDimension: 'ROWS' })/" src/sheets/tools/get_values/handler.ts
run "3. get_values sends a REST option beside the ID and the range" fail

perl -pi -e "s/return \{ range: read\.range, values: read\.values \};/return read;/" src/sheets/tools/get_values/handler.ts
run "4. get_values returns the REST projection whole (majorDimension included)" fail

perl -pi -e "s/return \{ content: \{ \.\.\.data \} \};/return { ...data } as never;/" src/sheets/tools/update_values/handler.ts
run "5. update_values returns the response at the top level, not under content" fail

perl -pi -e "s/requestBody: \{ values: formulas \}/requestBody: { formulas } as never/" src/sheets/tools/update_formulas/handler.ts
run "6. update_formulas sends the grid under formulas, not values" fail

perl -0pi -e "s/z\.string\(\)\.regex\(\/\^=\/, 'Expected a formula string starting with =\.'\)/z.string()/" src/sheets/tools/update_formulas/schema.ts
run "7. update_formulas accepts any string in a cell" fail

perl -0pi -e "s/    z\.literal\(''\),\n    z\.null\(\),\n/    z.literal(''),\n    z.null(),\n    z.number(),\n    z.boolean(),\n/" src/sheets/tools/update_formulas/schema.ts
run "8. update_formulas accepts a number or a boolean in a cell" fail

perl -pi -e "s/  input: z\.strictObject\(/  input: z.object(/" src/sheets/tools/get_values/schema.ts
run "9. get_values input no longer strict (a REST option would be dropped silently)" fail

perl -pi -e "s/  input: z\.strictObject\(/  input: z.object(/" src/sheets/tools/update_values/schema.ts
run "10. update_values input no longer strict (valueInputOption would be dropped silently)" fail

perl -pi -e "s/  input: z\.strictObject\(/  input: z.object(/" src/sheets/tools/update_formulas/schema.ts
run "11. update_formulas input no longer strict" fail

perl -pi -e "s/idempotentHint: false/idempotentHint: true/" src/sheets/tools/update_values/index.ts
run "12. update_values marked idempotent" fail

perl -pi -e "s/idempotentHint: false/idempotentHint: true/" src/sheets/tools/update_formulas/index.ts
run "13. update_formulas marked idempotent" fail

perl -pi -e "s/openWorldHint: true/openWorldHint: false/" src/sheets/tools/get_values/index.ts
run "14. get_values marked closed-world" fail

perl -pi -e "s/tools_list\/update_formulas'/tools_list\/update_values'/" src/sheets/tools/update_formulas/index.ts
run "15. update_formulas cites the update_values page as its source" fail

perl -pi -e "s/'Sets formulas in a range of a spreadsheet\.'/'Sets formulas in a range.'/" src/sheets/tools/update_formulas/index.ts
run "16. One word dropped from the update_formulas description" fail

perl -0pi -e "s/\n  update_formulas,\n/\n/; s/import \{ update_formulas \} from '\.\/update_formulas\/index\.js';\n//" src/sheets/tools/registry.ts
run "17. update_formulas not registered" fail

perl -0pi -e "s/\n  get_values,\n  update_spreadsheet,\n  update_values,\n/\n  update_values,\n  update_spreadsheet,\n  get_values,\n/" src/sheets/tools/registry.ts
run "18. The tools registered out of Google's order" fail

perl -0pi -e "s/\n  rest_get_values,\n/\n  get_values: rest_get_values,\n/" src/sheets/methods/registry.ts
run "19. The REST read registered under get_values again (a duplicate wire name)" fail

perl -0pi -e "s/\n  rest_update_values,\n/\n  rest_update_values,\n  put_values: rest_update_values,\n/" src/sheets/methods/registry.ts
run "20. An 83rd method registered" fail

perl -pi -e "s/openWorldHint: false/openWorldHint: true/" src/sheets/methods/rest_get_values/index.ts
run "21. rest_get_values takes the tool's open-world hint" fail

perl -pi -e "s/idempotentHint: true/idempotentHint: false/" src/sheets/methods/rest_update_values/index.ts
run "22. rest_update_values takes the tool's non-idempotent hint" fail

echo; echo "tracked changes after: $(git status --porcelain | wc -l)"
echo "mutations killed: $killed; survived: $survived"
[ $survived -eq 0 ]
