#!/usr/bin/env bash
# The focused tests of #413, run twice: at the head, and with the head's two
# test files laid over the base's source (so the source is the only difference).
# usage: unit-sensitivity.sh <head-checkout> <base-checkout>
set -u
head=$1; base=$2
tests="src/sheets/lib/rules.test.ts src/sheets/methods/set_data_validation/handler.test.ts"
run() { env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test src/sheets/lib/rules.test.ts src/sheets/methods/set_data_validation 2>&1; echo "exit $?"; }
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)  bun: $(bun --version)"
echo
echo "===== head source, head tests: $(git -C "$head" rev-parse HEAD) ====="
echo "\$ bun test src/sheets/lib/rules.test.ts src/sheets/methods/set_data_validation"
(cd "$head" && run)
echo
echo "===== base source, head tests: $(git -C "$base" rev-parse HEAD) with the head's test files ====="
for t in $tests; do git -C "$head" show "HEAD:$t" > "$base/$t"; done
echo "files differing from the base commit: $(git -C "$base" status --porcelain | tr '\n' ' ')"
(cd "$base" && run)
git -C "$base" checkout -- $tests
echo
echo "base checkout restored: $(git -C "$base" status --porcelain | wc -l) changes"
