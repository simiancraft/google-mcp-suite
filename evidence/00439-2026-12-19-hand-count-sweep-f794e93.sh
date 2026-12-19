#!/usr/bin/env bash
# Wide sweep for counts still typed by hand: in every tracked Markdown file
# except CHANGELOG.md and the generated CAPABILITIES.md files, every numeral
# or number word that sits within four words of a counting noun (tool, method,
# operation, key, name, entry, registry, request, type, row, op), after the
# marked counts (N<!-- count:key -->) are removed. Read-only.
# Usage: D=<checkout of the head> ./hand-count-sweep.sh
set -u
D=${D:?set D to a checkout of the head}
cd "$D" || exit 1
echo "# Wide sweep for counts typed by hand"
echo "# head: $(git rev-parse HEAD)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# files: $(git ls-files '*.md' | grep -vE '^CHANGELOG.md$|CAPABILITIES.md$' | wc -l) tracked Markdown files (CHANGELOG.md and the generated CAPABILITIES.md files left out)"
echo "# method: marked counts removed; fenced code blocks and table rows kept; one line per match: file:line: [match] line text (cut at 200 characters)"
echo
git ls-files '*.md' | grep -vE '^CHANGELOG.md$|CAPABILITIES.md$' | while read -r f; do
  python3 -I - "$f" <<'PY'
import re, sys
f = sys.argv[1]
NUM = r"(?:\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|dozen|both|none|no)"
NOUN = r"(?:tools?|toolsets?|methods?|operations?|ops?|keys?|names?|entries|entry|registr(?:y|ies)|requests?|request types?|types?|rows?|surfaces?|services?|servers?)"
PAT = re.compile(r"(?<![\w.#/=`-])" + NUM + r"(?![\w%.-]*\d)(?:\W+\w+){0,3}?\W+" + NOUN + r"\b", re.I)
MARK = re.compile(r"\d+<!-- count:[a-z.]+ -->")
for n, raw in enumerate(open(f, encoding="utf-8").read().split("\n"), 1):
    line = MARK.sub("", raw)
    for m in PAT.finditer(line):
        print(f"{f}:{n}: [{m.group(0)}] {line.strip()[:200]}")
PY
done
