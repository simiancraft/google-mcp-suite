#!/usr/bin/env bash
# What the head changes against the base, and whether the read path of #28 is
# left as the base has it: the files that differ, the blob of each read-side
# file at both commits, and which entity each side imports.
# usage: diff-scope.sh <base-sha> <head-sha>   (run inside a clone that has both commits)
set -u
base=$1; head=$2
fail=0
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "base: $(git rev-parse "$base")"
echo "head: $(git rev-parse "$head")"
echo "merge base: $(git merge-base "$base" "$head")"
echo
echo "===== \$ git diff --stat $base $head ====="
git diff --stat "$base" "$head"
echo
echo "===== files outside src/sheets that differ ====="
outside=$(git diff --name-only "$base" "$head" | grep -v '^src/sheets/' | wc -l)
echo "$outside"
[ "$outside" -eq 0 ] || fail=1
echo
echo "===== read-side and shared files: blob at the base and at the head ====="
for f in src/sheets/entities/DataValidationRuleReadout.ts src/sheets/lib/grid.ts src/sheets/entities/BooleanCondition.ts src/sheets/entities/ConditionValue.ts src/sheets/entities/DropdownStyle.ts src/sheets/methods/clear_data_validation/handler.ts src/sheets/methods/set_data_validation/schema.ts src/sheets/methods/set_data_validation/handler.ts; do
  a=$(git rev-parse "$base:$f"); b=$(git rev-parse "$head:$f")
  if [ "$a" = "$b" ]; then echo "identical  $f  $a"; else echo "DIFFERS    $f  $a $b"; fail=1; fi
done
echo
echo "===== at the head: which data validation entity each file imports ====="
for f in src/sheets/entities/DataValidationRuleReadout.ts src/sheets/lib/grid.ts src/sheets/entities/DataValidationRule.ts src/sheets/lib/rules.ts; do
  echo "$f:"
  git show "$head:$f" | grep -nE "^import .*DataValidationRule(Readout)?[ ,}]" | sed 's/^/  /'
done
readout_imports_setter=$(git show "$head:src/sheets/entities/DataValidationRuleReadout.ts" | grep -cE "from '\./DataValidationRule\.js'")
grid_imports_setter=$(git show "$head:src/sheets/lib/grid.ts" | grep -cE "entities/DataValidationRule\.js'")
echo
echo "DataValidationRuleReadout.ts imports of ./DataValidationRule.js: $readout_imports_setter"
echo "grid.ts imports of entities/DataValidationRule.js: $grid_imports_setter"
[ "$readout_imports_setter" -eq 0 ] && [ "$grid_imports_setter" -eq 0 ] || fail=1
echo
echo "===== at the head: where customUiMode is declared ====="
git show "$head:src/sheets/entities/DataValidationRule.ts" | grep -n -A2 'customUiMode:' | sed 's/^/DataValidationRule.ts: /'
git show "$head:src/sheets/entities/DataValidationRuleReadout.ts" | grep -n -A2 'customUiMode:' | sed 's/^/DataValidationRuleReadout.ts: /'
echo
echo "overall: $fail"
exit $fail
