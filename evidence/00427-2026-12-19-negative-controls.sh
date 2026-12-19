#!/usr/bin/env bash
# Negative controls for the get_spreadsheet handler tests: do they fail when the
# behavior under proof is absent or broken?
# Usage: negative-controls.sh <disposable-checkout-of-the-base> <head-sha>
# The checkout is modified freely and must be thrown away afterwards.
set -u
cd "$1" || exit 2
head_sha=$2
dir=src/sheets/methods/get_spreadsheet
run() { env -u CLAUDECODE bun test "$dir" 2>&1 | grep -E '^\(fail\)|^ *[0-9]+ (pass|fail)$'; }
echo "base: $(git rev-parse HEAD)   head: $head_sha   bun: $(bun --version)   date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"

echo
echo "===== control 1: the head's handler.test.ts against the base's handler and schema ====="
git checkout -q "$head_sha" -- "$dir/handler.test.ts"
run
git checkout -q HEAD -- "$dir/handler.test.ts"

echo
echo "===== baseline: the head's whole tree, unmutated ====="
git checkout -q "$head_sha" -- .
run

mutate() {
  local label=$1 from=$2 to=$3
  echo
  echo "===== mutation: $label ====="
  FROM="$from" TO="$to" python3 - "$dir/handler.ts" <<'PY'
import os, sys
path = sys.argv[1]
source = open(path).read()
assert source.count(os.environ['FROM']) == 1, 'mutation target not found exactly once'
open(path, 'w').write(source.replace(os.environ['FROM'], os.environ['TO']))
PY
  git diff --stat -- "$dir/handler.ts" | tail -1
  run
  git checkout -q "$head_sha" -- "$dir/handler.ts"
}
mutate 'send no fields mask' '      fields: spreadsheetFields(includeComments, includeGridData),
' ''
mutate 'mask never selects the grid' 'fields: spreadsheetFields(includeComments, includeGridData)' 'fields: spreadsheetFields(includeComments, false)'
mutate 'mask always selects the grid' 'fields: spreadsheetFields(includeComments, includeGridData)' 'fields: spreadsheetFields(includeComments, true)'
mutate 'mask ignores the comments opt-in' 'fields: spreadsheetFields(includeComments, includeGridData)' 'fields: spreadsheetFields(false, includeGridData)'
mutate 'do not forward ranges' '      ranges: args.ranges,
' ''
mutate 'do not forward includeGridData' '      includeGridData: args.includeGridData,
' ''
mutate 'project cells whether or not they were requested' 'return projectSpreadsheet(data, includeComments, includeGridData);' 'return projectSpreadsheet(data, includeComments, true);'
mutate 'never project cells' 'return projectSpreadsheet(data, includeComments, includeGridData);' 'return projectSpreadsheet(data, includeComments, false);'
mutate 'treat any defined includeGridData as on' "args.includeGridData === true" "args.includeGridData !== undefined"
