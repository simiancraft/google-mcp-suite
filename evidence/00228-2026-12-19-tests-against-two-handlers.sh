#!/usr/bin/env bash
# Runs handler.test.ts as it stands in a scratch checkout against two versions
# of handler.ts: the one at <old commit>, then the checkout's own. Restores the
# checkout's handler.ts afterwards.
#
# usage: tests-against-two-handlers.sh <scratch checkout> <bun binary> <old commit>
set -u
root=$1
bun_bin=$2
old=$3
handler=src/photos/methods/download_media_item/handler.ts
suite=src/photos/methods/download_media_item/handler.test.ts
cd "$root" || exit 2
head=$(git rev-parse HEAD)
old=$(git rev-parse "$old")

echo "test file: $suite at $head (blob $(git rev-parse "HEAD:$suite"))"
echo "bun: $("$bun_bin" --version)"
echo

run() {
  echo "\$ bun test $suite"
  "$bun_bin" test "$suite" 2>&1 |
    grep -E '^\(fail\)|^error:|^(Expected|Received)|^ *[0-9]+ (pass|fail)$|^Ran [0-9]+ tests|^TypeError' |
    cut -c1-260
  echo "exit code: ${PIPESTATUS[0]}"
  echo
}

echo "=== against the handler at $old (blob $(git rev-parse "$old:$handler"))"
git show "$old:$handler" >"$handler"
run

git checkout -q -- "$handler"
echo "=== against the handler at $head (blob $(git rev-parse "HEAD:$handler"))"
run
echo "restored: git status --porcelain reports $(git status --porcelain | wc -l) changed paths"
