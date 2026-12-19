#!/usr/bin/env bash
# Generated and counted documentation, and the issue's focused commands, in the clean checkout.
set -u
cd "$1"
echo "# commit: $(git rev-parse HEAD)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ); bun $(bun --version)"
overall=0
run() { echo; echo "\$ $*"; "$@" 2>&1; local c=$?; echo "[exit $c]"; [ $c -eq 0 ] || overall=1; }
sh_() { echo; echo "\$ $1"; bash -c "$1" 2>&1; local c=$?; echo "[exit $c]"; }
run bun run capabilities
sh_ 'git status --porcelain --untracked-files=no | wc -l   # tracked changes after regenerating'
run bun run typecheck
run bun test src/calendar/methods/watch_calendar_entries src/calendar/methods/watch_settings
run bun test src/calendar
run bun test src/suite/counts.test.ts src/calendar/operations.test.ts
sh_ 'grep -c "^| \[" src/calendar/CAPABILITIES.md   # rows in the Calendar operations table'
sh_ 'grep -c "REST Method" src/calendar/CAPABILITIES.md; grep -c "MCP Tool" src/calendar/CAPABILITIES.md   # methods, then tools'
sh_ 'for s in gmail calendar drive sheets docs; do printf "%s %s\n" $s $(grep -c "^| \[" src/$s/CAPABILITIES.md); done | awk "{print; n+=\$2} END{print \"sum\", n}"   # operation rows per service'
sh_ 'grep -n -o -E "(308|306) (self-describing )?operations|\[39\]|\(39\)|39 operations|37 operations|8 plus (29|31)|adds (29|31) REST methods|REST reference \(.methods/., [0-9]+\)" README.md ADOPTING.md src/calendar/README.md src/calendar/COVERAGE.md src/calendar/CAPABILITIES.md'
sh_ 'grep -n "watch_calendar_entries\|watch_settings" src/calendar/methods/registry.ts src/calendar/operations.test.ts'
sh_ 'grep -n -i "^## \|deferred" src/calendar/COVERAGE.md'
sh_ 'git show origin/main:src/calendar/COVERAGE.md | sed -n "/^## Deferred/,\$p"   # the section on main that this change removes'
sh_ 'grep -n "watch_events, watch_calendar_entries, and watch_settings" src/calendar/instructions.ts'
echo; echo "# overall: $([ $overall -eq 0 ] && echo PASS || echo FAIL)"
exit $overall
