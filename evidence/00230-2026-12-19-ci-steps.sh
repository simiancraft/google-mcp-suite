#!/usr/bin/env bash
# Runs the steps of the `check` job in .github/workflows/ci.yml, in order, in a
# clean checkout, under the Bun version the workflow pins. Each step's exit
# code is recorded; a failing step does not stop the ones after it.
#
# usage: ci-steps.sh <clean checkout> <path to the bun binary> [<full test log to write>]
set -u
root=$1
bun_bin=$2
full_log=${3:-}
shim=$(mktemp -d)
ln -s "$bun_bin" "$shim/bun"
export PATH="$shim:$PATH"
# Some agent shells set these, and bun then prints no per-test lines.
unset CLAUDECODE CLAUDE_CODE_ENTRYPOINT AGENT
cd "$root" || exit 2

echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version) ($(bun --revision))"
echo "node: $(node --version)"
echo "tree before: $(git status --porcelain | wc -l) changed or untracked paths"
echo

overall=0
step() {
  local name=$1
  shift
  local log
  log=$(mktemp)
  "$@" >"$log" 2>&1
  local code=$?
  echo "=== $name"
  echo "\$ $*"
  # The test step prints one line per test; keep the summary and any failure.
  if [ "$(wc -l <"$log")" -gt 80 ]; then
    grep -nE '^\(fail\)|^error:|^ *[0-9]+ (pass|fail|skip)|expect\(\) calls|^Ran [0-9]+ tests' "$log" | sed 's/^[0-9]*://'
    echo "... ($(wc -l <"$log") lines of output, summary lines shown)"
    [ -n "$full_log" ] && cp "$log" "$full_log"
  else
    cat "$log"
  fi
  echo "exit code: $code"
  echo
  [ "$code" -eq 0 ] || overall=1
  rm -f "$log"
}

step 'Install dependencies' bun install --frozen-lockfile
step 'Biome check' bun run lint
step 'Build' bun run build
step 'Typecheck (tsc)' bun run typecheck
step 'Test (with coverage)' bun test --coverage --coverage-reporter=lcov
step 'Dead code (knip)' bun run check:knip

echo '=== coverage of the source files this branch changes (from coverage/lcov.info)'
awk -F: '
  /^SF:/ { file = $2 }
  /^FNF:/ { fnf = $2 } /^FNH:/ { fnh = $2 }
  /^LF:/ { lf = $2 } /^LH:/ { lh = $2 }
  /^end_of_record/ {
    if (file ~ /^src\/(doctor\/services|host\/services|suite\/dispatch)\.ts$/)
      printf "%s  lines %d/%d  functions %d/%d\n", file, lh, lf, fnh, fnf
  }' coverage/lcov.info
echo

echo '=== generated files are current'
echo '$ bun run capabilities'
bun run capabilities >/dev/null 2>&1
echo "exit code: $?"
echo '$ git status --porcelain   (coverage/ and dist/ are ignored)'
git status --porcelain
echo "changed or untracked paths: $(git status --porcelain | wc -l)"
echo
echo "every CI step exited 0: $([ "$overall" -eq 0 ] && echo yes || echo NO)"
rm -rf "$shim"
exit "$overall"
