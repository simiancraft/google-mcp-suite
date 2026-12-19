#!/usr/bin/env bash
# First-Sheets-tool sweep: does any hand-written passage still say that Sheets
# has zero tools, an empty tool registry, or REST methods only, once the Sheets
# tool registry holds one entry and `bun run capabilities` has run?
# Sweeps every tracked Markdown file except CHANGELOG.md, paragraph by paragraph,
# at the head as committed and again with the probe in, then looks outside
# Markdown (tracked, non-test source). Restores the tree at the end.
# Usage: D=<scratch checkout of the head> ./first-sheets-tool-sweep.sh
set -u
D=${D:?set D to a scratch checkout of the head (git worktree add --detach <dir> <sha>; bun install --frozen-lockfile; bun run build)}
# bun 1.4.5 (the version CI pins) must be first on PATH
cd "$D" || exit 1

summary() { grep -E '^ *[0-9]+ (pass|fail)$' | tr -s ' ' | tr '\n' ';'; }
fails() { awk '/\.test\.ts:$/ {file=$0; sub(/:$/,"",file)} /^\(fail\)/ {t=$0; sub(/^\(fail\) /,"",t); sub(/ \[[0-9.]+ms\]$/,"",t); if (!seen[t]++) print "      " file " :: " t}'; }

# One line per match: file:line: [match] the text around it (about 110
# characters either side), markers removed, whitespace collapsed. A paragraph is
# a run of non-blank lines; a table row is its own paragraph. A paragraph is
# searched when it names Sheets or sits in a src/sheets/*.md file.
sweep() {
  git ls-files '*.md' | grep -v '^CHANGELOG.md$' | while read -r f; do
    python3 -I - "$f" <<'PY'
import re, sys
f = sys.argv[1]
PATTERN = re.compile(
    r"\bzero\b|\bnone\b|\bno (GA |MCP |Google MCP )?(tools?|toolset)|mirrors no|"
    r"\bempty\b|REST[- ](methods )?(only|throughout|sourced)|only REST|all REST|"
    r"methods[- ]only|purely|solely|exclusively|entirely|throughout|"
    r"without (a |an |any )?(GA |MCP )?tool|\b(has|have|ships?|with) no |\blacks?\b|"
    r"nothing from|not (yet )?(mirror|ship|transcrib|implement|offer)|unshipped|"
    r"\b0 (of the )?(GA |MCP )?tools|\b0 from the|\(0\)|\(0 plus|"
    r"every (shipped )?(operation|method)|each (operation|method)|all \d+ |"
    r"except Sheets|other than Sheets|unlike|whereas|"
    r"(Gmail|Calendar|Drive|Docs), (Gmail|Calendar|Drive|Docs), (Gmail|Calendar|Drive|Docs),? and (Gmail|Calendar|Drive|Docs) (combine|merge|mirror|ship)",
    re.I,
)
MARK = re.compile(r"<!-- count:[a-z.]+ -->")
in_sheets = f.startswith("src/sheets/")
lines = open(f, encoding="utf-8").read().split("\n")
def flush(start, buf):
    if not buf:
        return
    parts, offsets, pos = [], [], 0
    for i, raw in enumerate(buf):
        t = re.sub(r"\s+", " ", MARK.sub("", raw)).strip()
        offsets.append((pos, start + i))
        parts.append(t)
        pos += len(t) + 1
    text = " ".join(parts)
    if not (in_sheets or re.search(r"sheets", text, re.I)):
        return
    for m in PATTERN.finditer(text):
        line = [n for o, n in offsets if o <= m.start()][-1]
        a, b = max(0, m.start() - 110), min(len(text), m.end() + 110)
        print(f"{f}:{line}: [{m.group(0)}] {'...' if a else ''}{text[a:b]}{'...' if b < len(text) else ''}")
start, buf = None, []
for n, line in enumerate(lines, 1):
    if line.strip() == "":
        flush(start, buf); start, buf = None, []
    elif line.lstrip().startswith("|"):
        flush(start, buf); flush(n, [line]); start, buf = None, []
    else:
        if start is None:
            start = n
        buf.append(line)
flush(start, buf)
PY
  done
}

# The passages two review rounds and one proof round named, as a reader sees them.
passages() {
  show() { sed -E 's/<!-- count:[a-z.]+ -->//g' "$1" | sed -n "$2" | sed "s|^|    $1: |"; }
  show ADOPTING.md '44,49p'
  sed -E 's/<!-- count:[a-z.]+ -->//g' README.md | grep -noE 'REST plus MCP in one surface\.\*\* [^.]*\.' | sed 's|^|    README.md:|'
  sed -E 's/<!-- count:[a-z.]+ -->//g' README.md | grep -noE 'Sheets with [^)]*\) \([^)]*\)' | sed 's|^|    README.md:|'
  sed -E 's/<!-- count:[a-z.]+ -->//g' README.md | grep -noE 'Sheets merges both registries and currently ships [^.]*\.' | sed 's|^|    README.md:|'
  grep -nE '^ +sheets/ +#' README.md | sed 's|^|    README.md:|'
  grep -nE 'sheets/ +# the Sheets server' AGENTS.md | sed 's|^|    AGENTS.md:|'
  grep -noE 'Sheets merges both registries; [^.]*\.' AGENTS.md | sed 's|^|    AGENTS.md:|'
  show EXTENDING.md '140,144p'
  show ADDING-A-SERVICE.md '26,29p'
  show src/sheets/README.md '3,4p'
  grep -nE '^tools/ +#' src/sheets/README.md | sed 's|^|    src/sheets/README.md:|'
  sed -E 's/<!-- count:[a-z.]+ -->//g' src/sheets/README.md | grep -nE '^[0-9]+ operations' | cut -c1-60 | sed 's|^|    src/sheets/README.md:|'
  sed -E 's/<!-- count:[a-z.]+ -->//g' src/sheets/COVERAGE.md | grep -nE '^It currently ships|^This server ships' | sed 's|^|    src/sheets/COVERAGE.md:|'
  sed -n '5p' src/sheets/CAPABILITIES.md | sed 's|^|    src/sheets/CAPABILITIES.md:5: |'
}

# The phrases the reviews quoted, searched as fixed phrases in every tracked Markdown file.
phrases() {
  git ls-files '*.md' | grep -v '^CHANGELOG.md$' | xargs grep -nEi \
    'zero GA tools|zero tools|empty MCP tool registry|empty registry|registry is empty|REST only|REST methods only|only REST methods|REST methods throughout|every shipped operation comes|Gmail, Calendar, Drive, and Docs combine|None of the nine GA tools' \
    | cut -c1-260 | sed 's|^|    |'
}

served() { bun -e 'import { instructions } from "./src/sheets/instructions.ts"; console.log(instructions.match(/This Sheets server[^;]*;|Operation vocabulary transcribes[^.]*\./)?.[0] ?? "(no vocabulary sentence found)")'; }

echo "# First-Sheets-tool sweep"
echo "# head: $(git rev-parse HEAD)"
echo "# bun: $(bun --version)"
echo "# date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# tree at start: $(git status --porcelain | wc -l) changed files"
echo "# Markdown files swept: $(git ls-files '*.md' | grep -vc '^CHANGELOG.md$') (every tracked *.md except CHANGELOG.md)"
echo "# live counts: $(bun -e 'import {counts} from "./src/suite/counts.ts"; console.log(["sheets.tools","sheets.methods","sheets.operations","suite.operations"].map(k=>k+"="+counts[k]).join(" "))')"

echo
echo "## A. Each dispatchable service merges two registries (the claim the two reworded sentences make)"
echo "  src/suite/dispatch.ts: $(grep -nE '^export const services' src/suite/dispatch.ts)"
for s in gmail calendar drive docs sheets; do
  echo "  $(grep -nH 'mergeOperations(' src/$s/service.ts | sed 's/  */ /g'); tools/registry.ts keys: $(bun -e "import {tools} from './src/$s/tools/registry.ts'; console.log(Object.keys(tools).length)"); methods/registry.ts keys: $(bun -e "import {methods} from './src/$s/methods/registry.ts'; console.log(Object.keys(methods).length)")"
done
echo "  service folders that are not dispatchable (no bin, no marked counts):"
for s in chat photos slides tasks; do echo "  $(grep -nH 'mergeOperations(' src/$s/service.ts | sed 's/  */ /g')"; done

echo
echo "## B. At the head as committed (sheets.tools = 0)"
echo
echo "### B1. Sweep hits"
sweep | tee /tmp/.sweep-before.$$ | sed 's/^/  /'
echo "  hits: $(wc -l < /tmp/.sweep-before.$$)"
echo
echo "### B2. The named passages"
passages
echo
echo "### B3. The reviews' phrases, as fixed phrases"
phrases
echo
echo "### B4. Served Sheets instructions, vocabulary sentence"
echo "    $(served)"

echo
echo "## C. With one Sheets tool (probe: zz_probe, an alias of the first Sheets method), after bun run capabilities"
f=src/sheets/tools/registry.ts
ident=$(grep -m1 -oP '^import \{ \K\w+' src/sheets/methods/registry.ts)
sed -i "1i import { $ident } from '../methods/$ident/index.js';" "$f"
sed -i "s/= {} satisfies/= { zz_probe: $ident } satisfies/" "$f"
echo "  registry diff: $(git diff -U0 -- "$f" | grep -E '^[+-][^+-]' | tr '\n' ' ')"
cap=$(bun run capabilities 2>&1); code=$?
echo "  bun run capabilities: exit $code; $(echo "$cap" | grep 'Wrote operation counts'); $(echo "$cap" | grep -i 'sheets' | head -1)"
echo "  files changed besides the registry: $(git status --porcelain | grep -v "$f" | awk '{print $2}' | tr '\n' ' ')"
echo "  live counts: $(bun -e 'import {counts} from "./src/suite/counts.ts"; console.log(["sheets.tools","sheets.methods","sheets.operations","suite.operations"].map(k=>k+"="+counts[k]).join(" "))')"
echo
echo "### C1. Sweep hits"
sweep | tee /tmp/.sweep-after.$$ | sed 's/^/  /'
echo "  hits: $(wc -l < /tmp/.sweep-after.$$)"
echo
echo "### C1a. Hits that differ between B1 and C1 (< only before the probe, > only with it)"
diff /tmp/.sweep-before.$$ /tmp/.sweep-after.$$ | grep -E '^[<>]' | sed 's/^/  /'
echo
echo "### C2. The named passages"
passages
echo
echo "### C3. The reviews' phrases, as fixed phrases"
phrases
echo
echo "### C4. Served Sheets instructions, vocabulary sentence (source, not Markdown; nothing regenerates it)"
echo "    $(served)"
echo "    source: $(grep -nH 'restOnly' src/sheets/instructions.ts | sed 's/  */ /g')"
echo
echo "### C5. Tests with the probe in and no hand edit"
out=$(bun test src/suite/counts.test.ts 2>&1); echo "  bun test src/suite/counts.test.ts: $(echo "$out" | summary)"
out=$(bun test 2>&1); echo "  bun test (whole suite): $(echo "$out" | summary)"
echo "$out" | fails
echo
echo "### C6. Tracked non-Markdown, non-test files: lines with restOnly: 'Sheets', '(Sheets, Docs)', or Sheets within 80 characters of REST only, no tools, methods-only, or mirrors no"
git ls-files 'src/**/*.ts' 'scripts/**' '*.json' '*.jsonc' '*.yml' '*.toml' 'Dockerfile' | grep -vE '\.test\.ts$|^src/lib/testing/' | xargs grep -nEi "restOnly: 'Sheets'|\(Sheets, Docs\)|sheets[^\n]{0,80}(REST only|no (GA |MCP )?tools|methods-only|mirrors no)|(REST only|methods-only|mirrors no)[^\n]{0,80}sheets" | cut -c1-240 | sed 's/^/    /'

rm -f /tmp/.sweep-before.$$ /tmp/.sweep-after.$$
git checkout -q -- .
echo
echo "# scratch checkout restored: $(git status --porcelain | wc -l) changed files at $(git rev-parse HEAD)"
