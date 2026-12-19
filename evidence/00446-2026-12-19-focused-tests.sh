#!/usr/bin/env bash
# The four test files this change touches, with test names printed.
# Usage: focused-tests.sh <installed checkout at the head>
cd "$1" || exit 2
FILES="src/gmail/lib/message.test.ts src/gmail/tools/get_message/handler.test.ts src/gmail/tools/get_draft/handler.test.ts src/gmail/tools/update_draft/handler.test.ts"
echo "head: $(git rev-parse HEAD)"
echo "tracked changes: $(git status --porcelain --untracked-files=no | wc -l)"
echo "bun: $(bun --version)"
echo "\$ bun test $FILES"
echo
# bun prints pass lines only when these are unset.
env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test $FILES 2>&1
code=$?
echo "--- exit code: $code"
exit $code
