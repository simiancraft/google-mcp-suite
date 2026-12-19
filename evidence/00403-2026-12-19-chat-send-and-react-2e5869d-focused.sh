#!/usr/bin/env bash
# Focused tests, CAPABILITIES.md regeneration, line coverage of the changed files, and repeated runs
# of the two wall-clock assertions. Usage: bash focused.sh <out.txt>   (from the root of a clean checkout)
set -u
out=$1
export NO_COLOR=1
# bun hides passing tests when it detects an agent session; list them all.
unset CLAUDECODE
{
  echo "# Focused tests, CAPABILITIES.md regeneration, line coverage of the changed files, and repeated runs of the timed tests"
  echo "head: $(git rev-parse HEAD)"
  echo "bun: $(bun --version)"
  echo "date (UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo
} > "$out"
overall=0
step() {
  echo "================================================================" >> "$out"
  echo "\$ $*" >> "$out"
  "$@" >> "$out" 2>&1
  code=$?
  echo "exit code: $code" >> "$out"
  echo >> "$out"
  [ $code -ne 0 ] && overall=1
}
step bun test src/chat
step bun run capabilities
{
  echo "================================================================"
  echo "\$ git status --porcelain --untracked-files=no | wc -l"
  git status --porcelain --untracked-files=no | wc -l
  echo
} >> "$out"
bun test --coverage --coverage-reporter=lcov > /dev/null 2>&1 || overall=1
{
  echo "================================================================"
  echo "# Line coverage of every source file the change adds or edits, read from coverage/lcov.info"
  echo "# (written by the CI test step, bun test --coverage --coverage-reporter=lcov, at this head)"
  echo "# file: lines hit / lines found"
  for f in src/chat/entities/Citation.ts src/chat/entities/CitedSource.ts src/chat/lib/send.ts \
    src/chat/tools/add_reaction/handler.ts src/chat/tools/add_reaction/index.ts src/chat/tools/add_reaction/schema.ts \
    src/chat/tools/registry.ts src/chat/tools/send_message/handler.ts src/chat/tools/send_message/index.ts \
    src/chat/tools/send_message/schema.ts; do
    awk -v f="$f" '$0=="SF:"f{on=1} on&&/^LH:/{lh=substr($0,4)} on&&/^LF:/{lf=substr($0,4)} on&&/^end_of_record/{print f": "lh" / "lf; on=0; found=1} END{if(!found) print f": NOT IN lcov.info"}' coverage/lcov.info
  done
  echo
  echo "================================================================"
  echo "# The two tests that assert a wall-clock bound (under 1,000 ms each), run 50 times:"
  echo "# \$ bun test src/chat/tools/send_message/handler.test.ts   (x50; the reported duration of each timed test, in ms)"
} >> "$out"
runs=50; failed=0; : > /tmp/focused-timed.$$
for i in $(seq $runs); do
  log=$(bun test src/chat/tools/send_message/handler.test.ts 2>&1) || failed=$((failed+1))
  printf '%s\n' "$log" | grep -E "flood of unclosed" >> /tmp/focused-timed.$$
done
{
  for name in "refuses a flood of unclosed chat-user tags promptly, before sending" "reads a flood of unclosed users tokens promptly, as text with no mention"; do
    lines=$(grep -F "$name" /tmp/focused-timed.$$)
    reported=$(printf '%s\n' "$lines" | grep -c .)
    passed=$(printf '%s\n' "$lines" | grep -c '^(pass)')
    sorted=$(printf '%s\n' "$lines" | sed -n 's/.*\[\([0-9.]*\)ms\]$/\1/p' | sort -n)
    echo "$name"
    echo "  reported: $reported of $runs runs; passed: $passed; min $(printf '%s\n' "$sorted" | head -1) ms; median $(printf '%s\n' "$sorted" | sed -n "$(( (runs + 1) / 2 ))p") ms; max $(printf '%s\n' "$sorted" | tail -1) ms"
  done
  echo "runs of the file that exited non-zero: $failed of $runs"
  echo
  echo "tracked files modified after run: $(git status --porcelain --untracked-files=no | wc -l)"
  echo "overall: $overall"
} >> "$out"
[ $failed -ne 0 ] && overall=1
rm -f /tmp/focused-timed.$$
exit $overall
