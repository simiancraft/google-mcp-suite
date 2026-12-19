#!/usr/bin/env bash
# GitHub-rendered HTML of every Markdown document the branch touches, head
# against base. Read-only: two GETs per document against the contents API.
# Usage: HEAD_SHA=<sha> BASE_SHA=<sha> D=<checkout of the head> ./rendered-html.sh
set -u
REPO=${REPO:-simiancraft/google-mcp-suite}
HEAD_SHA=${HEAD_SHA:?}
BASE_SHA=${BASE_SHA:?}
D=${D:?set D to a checkout of the head}
W=$(mktemp -d)
MARKED="README.md ADOPTING.md src/gmail/README.md src/gmail/COVERAGE.md src/calendar/README.md src/calendar/COVERAGE.md src/drive/README.md src/drive/COVERAGE.md src/docs/README.md src/docs/COVERAGE.md src/sheets/README.md src/sheets/COVERAGE.md"
UNMARKED="AGENTS.md EXTENDING.md ADDING-A-SERVICE.md"

html() { # sha doc -> rendered HTML, the SHA replaced by a constant so blob links compare equal
  gh api "repos/$REPO/contents/$2?ref=$1" -H 'Accept: application/vnd.github.html' | sed "s/$1/SHA/g"
}
# One line per block element, tags dropped, entities decoded: the text a reader sees.
text() {
  python3 -I -c '
import sys, re, html
s = sys.stdin.read()
s = re.sub(r"<(?:/p|/h[1-6]|/li|/tr|/pre|/table|/ul|/ol|/blockquote|br ?/?|/div)>", "\n", s)
s = re.sub(r"</t[dh]>", " | ", s)
s = re.sub(r"<[^>]+>", "", s)
s = html.unescape(s)
print("\n".join(l.strip() for l in s.split("\n") if l.strip()))
'
}

echo "# GitHub-rendered HTML of each document the branch touches, head against base"
echo "# head: $HEAD_SHA"
echo "# base: $BASE_SHA (origin/main, and the merge base)"
echo "# method: gh api 'repos/$REPO/contents/<doc>?ref=<sha>' -H 'Accept: application/vnd.github.html'; each SHA replaced with the constant SHA; then cmp"
echo "# columns: document, count markers in the head source, rendered bytes at the head, sha256 (first 16) of head and base HTML, verdict, occurrences of a real marker ('count:<service>.<kind> --') in the head HTML"
echo "# fetched: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo
same=0; differ=""
for doc in $MARKED $UNMARKED; do
  safe=${doc//\//_}
  html "$HEAD_SHA" "$doc" > "$W/$safe.head.html"
  html "$BASE_SHA" "$doc" > "$W/$safe.base.html"
  h=$(sha256sum < "$W/$safe.head.html" | cut -c1-16); b=$(sha256sum < "$W/$safe.base.html" | cut -c1-16)
  markers=$(grep -oE '<!-- count:[a-z.]+ -->' "$D/$doc" | wc -l)
  leaked=$(grep -oE 'count:[a-z]+\.[a-z]+ --' "$W/$safe.head.html" | wc -l)
  if [ "$h" = "$b" ]; then verdict=identical; same=$((same+1)); else verdict=DIFFERS; differ="$differ $doc"; fi
  printf '%-26s markers=%-2s bytes=%-6s head=%s base=%s %-9s marker-text=%s\n' "$doc" "$markers" "$(wc -c < "$W/$safe.head.html")" "$h" "$b" "$verdict" "$leaked"
done
echo
echo "$same of $(echo $MARKED $UNMARKED | wc -w) identical; differing:$differ"
echo
echo "# for each differing document: unified diff of the visible text (one line per block element, tags dropped), base to head"
for doc in $differ; do
  safe=${doc//\//_}
  text < "$W/$safe.base.html" > "$W/$safe.base.txt"; text < "$W/$safe.head.html" > "$W/$safe.head.txt"
  echo
  echo "## $doc"
  diff -U0 --label "base $doc" --label "head $doc" "$W/$safe.base.txt" "$W/$safe.head.txt" | grep -vE '^@@'
  echo "(block elements at base and head: $(grep -oE '<(p|h[1-6]|li|tr|pre)[ >]' "$W/$safe.base.html" | wc -l), $(grep -oE '<(p|h[1-6]|li|tr|pre)[ >]' "$W/$safe.head.html" | wc -l))"
done
echo
echo "# source: lines of each marked document at the head that open with a marker (an HTML block in CommonMark)"
for doc in $MARKED; do printf '%s: %s\n' "$doc" "$(grep -cE '^\s*<!-- count:' "$D/$doc")"; done
echo
echo "# source: head documents with every '<!-- count:<key> -->' removed, against the base document"
for doc in $MARKED; do
  if diff -q <(sed -E 's/<!-- count:[a-z.]+ -->//g' "$D/$doc") <(git -C "$D" show "$BASE_SHA:$doc") >/dev/null; then echo "$doc: byte-identical after stripping"
  else echo "$doc: $(diff <(sed -E 's/<!-- count:[a-z.]+ -->//g' "$D/$doc") <(git -C "$D" show "$BASE_SHA:$doc") | grep -c '^>') base line(s) reworded"; fi
done
