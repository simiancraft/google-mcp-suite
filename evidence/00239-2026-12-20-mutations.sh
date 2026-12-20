#!/usr/bin/env bash
# Each mutation is applied to a scratch checkout of the commit under proof, the focused test
# command the issue names is run, and the checkout is restored before the next one. Nothing is
# committed. A mutation that the tests do not notice would end "[exit 0]". Failing test names and
# error kinds are printed once each (bun prints a failure in place and again in its summary).
# Usage: mutations.sh <scratch checkout>
cd "$1" || exit 2
echo "# Mutations at $(git rev-parse HEAD)"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ); bun $(bun --version)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
T="bun test src/sheets src/suite/counts.test.ts"
survived=0
run() { # label, expectation
  local label="$1" expect="$2"
  echo; echo "## $label"
  echo "expected: $expect"
  if [ -n "$(git status --porcelain --untracked-files=no)" ]; then echo "mutation:"; git diff --unified=0 | grep -E '^(\+\+\+|[-+][^-+])'; else echo "mutation: (none)"; fi
  echo "\$ $T"
  $T 2>&1 | grep -E '^\(fail\)|^ *[0-9]+ (pass|fail)$|^Ran |^error|rror:' | sed -E 's/ \[[0-9.]+ms\]$//' | sort -u
  local code=${PIPESTATUS[0]}
  echo "[exit $code]"
  if [ "$expect" != pass ] && [ $code -eq 0 ]; then survived=$((survived + 1)); echo "SURVIVED"; fi
  if [ "$expect" = pass ] && [ $code -ne 0 ]; then survived=$((survived + 1)); echo "BASELINE FAILED"; fi
  git checkout -q -- .
}
H=src/sheets/tools/get_spreadsheet/handler.ts
run "0. Unmutated" pass

perl -0pi -e 's/(      includeGridData,\n)      ranges,\n(      fields:)/$1$2/' $H
run "1. The handler does not forward ranges" fail

perl -0pi -e 's/(      spreadsheetId,\n)      includeGridData,\n(      ranges,\n      fields:)/$1$2/' $H
run "2. The handler does not forward includeGridData" fail

perl -pi -e "s/fields: fields\?\.length \? fields\.join\(','\) : undefined/fields: fields?.join(',')/" $H
run "3. An empty fields list is sent as an empty mask" fail

perl -pi -e "s/fields\.join\(','\)/fields.join(' ')/" $H
run "4. The mask paths are joined with a space, not a comma" fail

perl -pi -e "s/commentsIncluded \? 'COMMENTS_VIEW_MODE_INCLUDED' : undefined/commentsIncluded ? 'COMMENTS_VIEW_MODE_INCLUDED' : 'COMMENTS_VIEW_MODE_OMITTED'/" $H
run "5. commentsIncluded false or omitted sends the omitted mode instead of no mode" fail

perl -pi -e "s/commentsViewMode: commentsIncluded \? 'COMMENTS_VIEW_MODE_INCLUDED' : undefined,/commentsViewMode: undefined,/" $H
run "6. commentsIncluded is not mapped at all" fail

perl -pi -e "s/fields: fields\?\.length \? fields\.join\(','\) : undefined/fields: fields?.length ? [...fields, ...(commentsIncluded ? ['comments', 'sheets.commentAnchors'] : [])].join(',') : undefined/" $H
run "7. Comment paths are added to a caller's mask" fail

perl -pi -e 's/return \{ content: \{ \.\.\.data \} \};/return { content: { spreadsheetId: data.spreadsheetId, properties: data.properties } };/' $H
run "8. The resource is projected, not returned whole" fail

perl -pi -e 's/return \{ content: \{ \.\.\.data \} \};/return { ...data } as never;/' $H
run "9. The resource is returned at the top level, not under content" fail

perl -pi -e 's/  input: z\.strictObject\(/  input: z.looseObject(/' src/sheets/tools/get_spreadsheet/schema.ts
run "10. The tool's input is loose (unknown keys pass)" fail

perl -0pi -e 's/(\.record\(z\.string\(\), z\.unknown\(\)\)\n)\s+\.optional\(\)\n/$1/' src/sheets/tools/get_spreadsheet/schema.ts
run "11. The output schema requires content" fail

perl -pi -e 's/openWorldHint: true,/openWorldHint: false,/' src/sheets/tools/get_spreadsheet/index.ts
run "12. The tool is served closed-world" fail

perl -pi -e 's/idempotentHint: true,/idempotentHint: false,/' src/sheets/tools/get_spreadsheet/index.ts
run "13. The tool is served non-idempotent" fail

perl -pi -e 's/openWorldHint: false,/openWorldHint: true,/' src/sheets/methods/rest_get_spreadsheet/index.ts
run "14. The renamed method is served open-world" fail

perl -pi -e "s#reference/mcp/tools_list/get_spreadsheet',#reference/rest/v4/spreadsheets/get',#" src/sheets/tools/get_spreadsheet/index.ts
run "15. The tool's source is the REST page" fail

perl -pi -e 's/Defaults to false\.\x27,$/Defaults to false\x27,/ if /includeGridData/' src/sheets/tools/get_spreadsheet/index.ts
run "16. One character of the description differs from the page" fail

perl -pi -e 's/export const tools = \{ get_spreadsheet, update_spreadsheet \}/export const tools = { update_spreadsheet }/' src/sheets/tools/registry.ts
run "17. The tool is not registered" fail

perl -0pi -e 's/\n  rest_get_spreadsheet,\n/\n  rest_get_spreadsheet,\n  get_spreadsheet: rest_get_spreadsheet,\n/' src/sheets/methods/registry.ts
run "18. The method is also registered under its former name" fail

perl -0pi -e 's/\n  rest_get_spreadsheet,\n/\n/' src/sheets/methods/registry.ts
run "19. The renamed method is not registered" fail

perl -pi -e "s/      commentsViewMode: args\.commentsViewMode,\n//" src/sheets/methods/rest_get_spreadsheet/handler.ts
run "20. The renamed method stops forwarding commentsViewMode" fail

echo; echo "tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
echo "mutations the tests did not notice: $survived"
exit $survived
