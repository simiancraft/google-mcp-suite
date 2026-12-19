#!/usr/bin/env bash
# Negative controls for get_spreadsheet_by_data_filter: do the tests fail when
# the behavior under proof is absent or broken?
# Usage: negative-controls.sh <disposable-checkout-of-the-head>
# The checkout is modified freely and restored after each mutation.
set -u
cd "$1" || exit 2
dir=src/sheets/methods/get_spreadsheet_by_data_filter
run() { env -u CLAUDECODE bun test "$dir" src/sheets/operations.test.ts src/sheets/service.test.ts src/suite/counts.test.ts 2>&1 | grep -E '^\(fail\)|^ *[0-9]+ (pass|fail)$|^error:'; }
echo "head: $(git rev-parse HEAD)   bun: $(bun --version)   date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "tests run per control: $dir, src/sheets/operations.test.ts, src/sheets/service.test.ts, src/suite/counts.test.ts"

echo
echo "===== baseline: the head, unmutated ====="
run

mutate() {
  local label=$1 file=$2 from=$3 to=$4
  echo
  echo "===== mutation: $label ====="
  FROM="$from" TO="$to" python3 - "$file" <<'PY'
import os, sys
path = sys.argv[1]
source = open(path).read()
assert source.count(os.environ['FROM']) == 1, 'mutation target not found exactly once'
open(path, 'w').write(source.replace(os.environ['FROM'], os.environ['TO']))
PY
  git diff --stat -- "$file" | tail -1
  run
  git checkout -q HEAD -- "$file"
}
h=$dir/handler.ts
mutate 'send no fields mask' $h '    fields: spreadsheetFields(false, includeGridData),
' ''
mutate 'mask never selects the grid' $h 'fields: spreadsheetFields(false, includeGridData)' 'fields: spreadsheetFields(false, false)'
mutate 'mask always selects the grid' $h 'fields: spreadsheetFields(false, includeGridData)' 'fields: spreadsheetFields(false, true)'
mutate 'mask selects comments' $h 'fields: spreadsheetFields(false, includeGridData)' 'fields: spreadsheetFields(true, includeGridData)'
mutate 'do not send spreadsheetId' $h '    spreadsheetId: args.spreadsheetId,
' ''
mutate 'send the filters without the converter (no one-selector refusal)' $h 'dataFilters: args.dataFilters.map(toGoogleDataFilter),' 'dataFilters: args.dataFilters,'
mutate 'send only the first filter' $h 'dataFilters: args.dataFilters.map(toGoogleDataFilter),' 'dataFilters: args.dataFilters.slice(0, 1).map(toGoogleDataFilter),'
mutate 'do not forward includeGridData in the body' $h '      includeGridData: args.includeGridData,
' ''
mutate 'always send includeGridData true in the body' $h 'includeGridData: args.includeGridData,' 'includeGridData: true,'
mutate 'send the normalized boolean in the body (false when omitted)' $h 'includeGridData: args.includeGridData,' 'includeGridData,'
mutate 'treat any defined includeGridData as on' $h 'args.includeGridData === true' 'args.includeGridData !== undefined'
mutate 'project cells whether or not they were requested' $h 'return projectSpreadsheet(data, false, includeGridData);' 'return projectSpreadsheet(data, false, true);'
mutate 'never project cells' $h 'return projectSpreadsheet(data, false, includeGridData);' 'return projectSpreadsheet(data, false, false);'
mutate 'project comments' $h 'return projectSpreadsheet(data, false, includeGridData);' 'return projectSpreadsheet(data, true, includeGridData);'
s=$dir/schema.ts
mutate 'schema: allow an empty dataFilters list' $s '      .min(1)
' ''
mutate 'schema: accept unknown inputs (not strict)' $s 'input: z.strictObject({' 'input: z.object({'
mutate 'schema: return the plain Spreadsheet, not the readout' $s 'output: SpreadsheetReadout,' 'output: SpreadsheetReadout.omit({ sheets: true }),'
i=$dir/index.ts
mutate 'index: not read-only' $i 'readOnlyHint: true,' 'readOnlyHint: false,'
mutate 'index: destructive' $i 'destructiveHint: false,' 'destructiveHint: true,'
mutate 'index: open-world' $i 'openWorldHint: false,' 'openWorldHint: true,'
mutate 'index: source off the REST reference' $i "'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/getByDataFilter'" "'https://example.com/getByDataFilter'"
mutate 'registry: operation not registered' src/sheets/methods/registry.ts '  get_spreadsheet_by_data_filter,
  create_spreadsheet,' '  create_spreadsheet,'

echo
echo "tree after: $(git status --porcelain | grep -v '^?? coverage/' | wc -l) changes"
