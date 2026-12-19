#!/usr/bin/env bash
# Every paragraph (or table row, or heading) of the 12 marked documents that
# holds a marked count, with each numeral or number word in it that is NOT
# marked: the hand-typed numbers that sit beside generated ones. Read-only.
# Usage: D=<checkout of the head> ./numbers-beside-marked-counts.sh
set -u
D=${D:?set D to a checkout of the head}
cd "$D" || exit 1
DOCS="README.md ADOPTING.md src/gmail/README.md src/gmail/COVERAGE.md src/calendar/README.md src/calendar/COVERAGE.md src/drive/README.md src/drive/COVERAGE.md src/docs/README.md src/docs/COVERAGE.md src/sheets/README.md src/sheets/COVERAGE.md"
echo "# Hand-typed numbers in the paragraphs that hold a marked count"
echo "# head: $(git rev-parse HEAD)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# method: a paragraph is a run of non-blank lines; a table row or a heading is its own paragraph. Marked counts are shown as {key}. URLs, link targets, and code spans are removed before numbers are searched."
echo "# columns: file:first line: marked keys | unmarked numbers and number words | the paragraph (cut at 420 characters)"
echo
for d in $DOCS; do python3 -I - "$d" <<'PY'
import re, sys
f = sys.argv[1]
MARK = re.compile(r"(\d+)<!-- count:([a-z.]+) -->")
WORDS = r"zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|dozen|none|both"
NUM = re.compile(r"(?<![\w./#-])(?:\d[\d,]*|" + WORDS + r")(?![\w/-])", re.I)
lines = open(f, encoding="utf-8").read().split("\n")
total = 0
def flush(start, buf):
    global total
    if not buf: return
    text = " ".join(l.strip() for l in buf)
    keys = MARK.findall(text)
    if not keys: return
    shown = MARK.sub(lambda m: "{" + m.group(2) + "}", text)
    bare = re.sub(r"\]\([^)]*\)", "]", shown)          # link targets
    bare = re.sub(r"https?://\S+", "", bare)            # URLs
    bare = re.sub(r"`[^`]*`", "", bare)                 # code spans
    bare = re.sub(r"<[^>]+>", "", bare)                 # raw HTML tags
    nums = NUM.findall(bare)
    total += 1
    print(f"{f}:{start}: {','.join(sorted(set(k for _, k in keys)))} | {', '.join(nums) if nums else '(none)'} | {shown[:420]}")
start, buf = None, []
for n, line in enumerate(lines, 1):
    s = line.strip()
    if s == "":
        flush(start, buf); start, buf = None, []
    elif s.startswith("|") or s.startswith("#"):
        flush(start, buf); flush(n, [line]); start, buf = None, []
    else:
        if start is None: start = n
        buf.append(line)
flush(start, buf)
PY
done
