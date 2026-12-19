#!/usr/bin/env bash
# Sweep for registry counts that are still typed by hand: every numeral or
# number word in the documents that equals a live registry count and carries
# no marker. Read-only. Usage: D=<checkout of the head> ./unmarked-count-sweep.sh
set -u
D=${D:?set D to a checkout of the head (bun install --frozen-lockfile done)}
cd "$D" || exit 1
DOCS="README.md ADOPTING.md src/gmail/README.md src/gmail/COVERAGE.md src/calendar/README.md src/calendar/COVERAGE.md src/drive/README.md src/drive/COVERAGE.md src/docs/README.md src/docs/COVERAGE.md src/sheets/README.md src/sheets/COVERAGE.md AGENTS.md EXTENDING.md ADDING-A-SERVICE.md"
echo "# Sweep for unmarked registry counts"
echo "# head: $(git rev-parse HEAD)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# documents: the 12 marked documents, AGENTS.md, EXTENDING.md, and ADDING-A-SERVICE.md"
echo "# live counts: $(bun -e 'import {counts} from "./src/suite/counts.ts"; console.log(Object.entries(counts).map(([k,v])=>k+"="+v).join(" "))')"
echo "# method: each line has its marked counts (N<!-- count:key -->) removed first, so only unmarked text is searched"
strip() { sed -E 's/[0-9]+<!-- count:[a-z.]+ -->//g' "$1"; }
echo
echo "## 1. Any unmarked numeral equal to a service or suite total, or to a tools or methods count of 30 or more"
echo "##    (311, 82, 76, 58, 57, 56, 46, 43, 39, 31, 30; as a whole number, anywhere)"
for d in $DOCS; do strip "$d" | grep -nE '(^|[^0-9A-Za-z.#/_=-])(311|82|76|58|57|56|46|43|39|31|30)([^0-9A-Za-z%_-]|$)' | sed "s|^|$d:|"; done
echo
echo "## 2. An unmarked small count (13, 8, 1, 0, or a number word up to thirteen, or none/no) directly before tool(s), method(s), or operation(s),"
echo "##    with up to two words between (GA, MCP, REST, curated, Drive, ...)"
for d in $DOCS; do strip "$d" | grep -noiE '\b(13|8|1|0|zero|none|no|one|eight|thirteen) ((of the|of) )?([A-Za-z]+ ){0,2}(tools?|methods?|operations?)\b' | sed "s|^|$d:|"; done
echo
echo "## 3. Counts of marked numbers, by document"
for d in $DOCS; do printf '%s: %s\n' "$d" "$(grep -oE '[0-9]+<!-- count:[a-z.]+ -->' "$d" | wc -l)"; done
