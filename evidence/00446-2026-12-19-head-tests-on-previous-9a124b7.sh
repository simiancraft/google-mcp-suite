#!/usr/bin/env bash
# The head's four test files run against the source of the previous head: they must fail without the source change.
# Usage: head-tests-on-previous.sh <installed checkout of the previous head> <checkout at the head>
main=$(cd "$1" && pwd) || exit 2
head=$(cd "$2" && pwd) || exit 2
FILES="src/gmail/lib/message.test.ts src/gmail/tools/get_message/handler.test.ts src/gmail/tools/get_draft/handler.test.ts src/gmail/tools/update_draft/handler.test.ts"
cd "$main" || exit 2
echo "source: the previous head $(git rev-parse HEAD)"
echo "test files: taken from the head $(git -C "$head" rev-parse HEAD)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
echo "bun: $(bun --version)"
for f in $FILES; do cp "$head/$f" "$main/$f"; done
echo "\$ bun test $FILES"
echo
git status --porcelain --untracked-files=no
echo
env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test $FILES 2>&1
code=$?
echo "--- exit code: $code"
git checkout -- $FILES
echo "restored; tracked changes: $(git status --porcelain --untracked-files=no | wc -l)"
exit $code
