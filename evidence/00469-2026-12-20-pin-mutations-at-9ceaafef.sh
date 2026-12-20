#!/usr/bin/env bash
# Each mutation is applied to a scratch checkout of the commit under proof, the named test
# command is run, and the checkout is restored before the next one. Nothing is committed.
# Usage: pin-mutations.sh <scratch checkout>
cd "$1" || exit 2
echo "# Pin mutations at $(git rev-parse HEAD)"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ); bun $(bun --version)"
echo "tracked changes before: $(git status --porcelain | wc -l)"
run() { # label, expectation, test command...
  local label="$1" expect="$2"; shift 2
  echo; echo "## $label"
  echo "expected: $expect"
  if [ -n "$(git status --porcelain)" ]; then echo "mutation:"; git diff --unified=0 | grep -E '^(\+\+\+|[-+][^-+])' ; else echo "mutation: (none)"; fi
  echo "\$ $*"
  "$@" 2>&1 | grep -vE '^\(pass\)' 
  local code=${PIPESTATUS[0]}
  echo "[exit $code]"
  git checkout -q -- . 
}
T="bun test src/sheets/operations.test.ts"

run "0. Unmutated" "pass" $T

perl -0pi -e "s/    openInputs: \{\n.*?\n    \},\n//s" src/sheets/operations.test.ts
run "1. The pin without the Sheets entry (openInputs removed)" "fail: the path is unlisted" $T

perl -pi -e "s/'update_spreadsheet\.properties\.requests\.items':/'update_spreadsheet.properties.requests':/" src/sheets/operations.test.ts
run "2. The entry one level off (requests, not requests.items)" "fail: the real path is unlisted and the listed one is stale" $T

perl -pi -e "s/^    openInputs: \{\n/    openInputs: {\n      'update_spreadsheet.properties.writeControl': 'An extra entry that no open object answers to.',\n/" src/sheets/operations.test.ts
run "3. A second listed path that is strict on the wire" "fail: the extra entry is stale" $T

perl -pi -e "s/z\.strictObject\(/z.looseObject(/" src/sheets/entities/WriteControl.ts
run "4. A second loose object on the wire (writeControl made loose), entry list unchanged" "fail: the new path is unlisted" $T

perl -pi -e "s/  input: z\.strictObject\(/  input: z.looseObject(/" src/sheets/tools/update_spreadsheet/schema.ts
run "5. The input wrapper made loose, entry list unchanged" "fail: the wrapper is unlisted" $T

perl -pi -e "s/z\.strictObject\(/z.looseObject(/" src/sheets/methods/duplicate_sheet/schema.ts
run "6. A purpose-named method's input made loose (duplicate_sheet), entry list unchanged" "fail: the method's path is unlisted" $T

perl -0pi -e "s/(import \{ duplicate_sheet \} from '\.\/duplicate_sheet\/index\.js';\n)/\$1import { update_spreadsheet } from '..\/tools\/update_spreadsheet\/index.js';\n/; s/\n  duplicate_sheet,\n/\n  duplicate_sheet,\n  update_spreadsheet,\n/" src/sheets/methods/registry.ts
run "7. update_spreadsheet registered a second time, in the methods registry" "fail: the merge refuses a duplicate wire name" bun test src/sheets/service.test.ts

perl -0pi -e "s/export const tools = \{ update_spreadsheet \}/export const tools = {}/" src/sheets/tools/registry.ts
run "8. update_spreadsheet not registered (the tools registry emptied)" "fail: the count, open-world, non-idempotent, and open-input pins, and the generated CAPABILITIES.md" $T

echo; echo "tracked changes after: $(git status --porcelain | wc -l)"
