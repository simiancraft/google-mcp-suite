#!/usr/bin/env bash
# The command issue #414 names, run from the checkout root at the head.
set -u
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version)"
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo
echo '$ bun test src/calendar/methods/list_calendar_entries src/calendar/operations.test.ts src/lib/capabilities.test.ts'
bun test src/calendar/methods/list_calendar_entries src/calendar/operations.test.ts src/lib/capabilities.test.ts 2>&1
code=$?
echo "--- exit $code ---"
exit $code
