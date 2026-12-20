#!/usr/bin/env bash
# Read-only: src/sheets/COVERAGE.md at two commits, rendered by GitHub's Markdown API in the mode
# github.com uses for a repository file ("markdown": no issue autolinking), and the anchors for
# issue 461 in each rendering.
# Usage: coverage-link-rendered.sh <checkout> <prior sha> <head sha> <out dir>
cd "$1" || exit 2
prior="$2"; head="$3"; out="$4"
echo "# src/sheets/COVERAGE.md as GitHub's Markdown API renders it, at $prior and at $head"
echo "captured: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
for sha in "$prior" "$head"; do
  echo
  echo "## $sha"
  echo "\$ git show $sha:src/sheets/COVERAGE.md | jq -Rs '{text: ., mode: \"markdown\"}' | gh api -X POST /markdown --input -"
  git show "$sha:src/sheets/COVERAGE.md" | jq -Rs '{text: ., mode: "markdown"}' | gh api -X POST /markdown --input - > "$out/coverage-$sha.html"
  echo "source: $(git show "$sha:src/sheets/COVERAGE.md" | wc -c) bytes, blob $(git rev-parse "$sha:src/sheets/COVERAGE.md"); rendered: $(wc -c < "$out/coverage-$sha.html") bytes, sha256 $(sha256sum < "$out/coverage-$sha.html" | cut -d' ' -f1)"
  echo "anchors whose target is issue 461: $(grep -o '<a [^>]*href="[^"]*/issues/461"[^>]*>[^<]*</a>' "$out/coverage-$sha.html" | wc -l)"
  grep -o '<a [^>]*href="[^"]*/issues/461"[^>]*>[^<]*</a>' "$out/coverage-$sha.html" | sed 's/^/  /'
  echo "the sentence that names 461, as rendered:"
  tr '\n' ' ' < "$out/coverage-$sha.html" | grep -o 'not a verdict that the field is absent or unneeded:.\{0,260\}' | sed 's/^/  /'
done
echo
echo "## The two renderings compared"
echo "\$ diff <(prior, one tag or text run per line) <(head, the same)"
split() { tr '\n' ' ' < "$1" | sed 's/</\n</g; s/>/>\n/g' | sed 's/^ *//; s/ *$//' | grep -v '^$'; }
diff <(split "$out/coverage-$prior.html") <(split "$out/coverage-$head.html")
echo "[diff exit $?]"
echo "\$ the same comparison with whitespace squeezed and each rendering read as text only"
text() { tr '\n' ' ' < "$1" | sed 's/<[^>]*>//g' | tr -s ' '; }
[ "$(text "$out/coverage-$prior.html")" = "$(text "$out/coverage-$head.html")" ] && echo "text content: identical" || echo "text content: DIFFERS"
