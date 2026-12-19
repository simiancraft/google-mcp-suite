#!/usr/bin/env bash
# Searches behind the "no stale preview claim remains" and "published counts agree" claims.
# Usage (from the repository root):
#   curl -sS -o discovery.json 'https://docs.googleapis.com/$discovery/rest?version=v1'
#   curl -sSL -o request.html 'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request'
#   searches.sh discovery.json request.html
# Read-only: git grep, jq, and text tools over the two downloaded files.
set -u
export LC_ALL=C
discovery=$1; page=$2
five='insertComment addCommentReply updateCommentPost deleteCommentReply deleteComment'
echo "head: $(git rev-parse HEAD)"
echo "discovery.json sha256: $(sha256sum < "$discovery" | cut -d' ' -f1), revision $(jq -r .revision "$discovery")"
echo "request.html   sha256: $(sha256sum < "$page" | cut -d' ' -f1)"

echo
echo "== 1. Every 'preview' in the Markdown reference text (case-insensitive) =="
git grep -n -i 'preview' -- '*.md' ':!CHANGELOG.md' | cut -c1-200

echo
echo "== 2. 'preview' in src/docs TypeScript, minus the suggestionsViewMode enum members =="
git grep -n -i 'preview' -- 'src/docs/*.ts' | grep -v 'PREVIEW_SUGGESTIONS_ACCEPTED\|PREVIEW_WITHOUT_SUGGESTIONS' | cut -c1-200

echo
echo "== 3. Lines that mention both a comment request (or its method) and 'preview': expected none =="
git grep -n -i -E 'insert_?comment|add_?comment_?reply|update_?comment_?post|delete_?comment' -- '*.md' 'src/docs/*.ts' ':!CHANGELOG.md' \
  | grep -i 'preview' | cut -c1-200
echo "(count: $(git grep -n -i -E 'insert_?comment|add_?comment_?reply|update_?comment_?post|delete_?comment' -- '*.md' 'src/docs/*.ts' ':!CHANGELOG.md' | grep -c -i 'preview'))"

echo
echo "== 4. Discovery: the five request descriptions, and any preview label =="
for key in $five; do
  jq -r --arg k "$key" '.schemas.Request.properties[$k] | "\($k) -> \(.["$ref"]): \(.description)"' "$discovery"
done
echo "'Developer Preview' occurrences in the Discovery document: $(grep -c -i 'developer preview' "$discovery")"
echo "'preview' in the five request schemas: $(for key in $five; do jq -c --arg k "$key" '.schemas[.schemas.Request.properties[$k]["$ref"]]' "$discovery"; done | grep -c -i 'preview')"

echo
echo "== 5. Google's REST reference page for Request, against Discovery =="
tr '\n' ' ' < "$page" | grep -o 'id="[A-Za-z]*Request"' | sed 's/id="//;s/"//' | grep -v '^Request$' | sort -u > /tmp/page-types.$$
jq -r '.schemas.Request.properties[]["$ref"]' "$discovery" | sort -u > /tmp/discovery-types.$$
echo "request types with a section on the page: $(wc -l < /tmp/page-types.$$); in Discovery: $(wc -l < /tmp/discovery-types.$$)"
echo "only on the page:    [$(comm -23 /tmp/page-types.$$ /tmp/discovery-types.$$ | tr '\n' ' ')]"
echo "only in Discovery:   [$(comm -13 /tmp/page-types.$$ /tmp/discovery-types.$$ | tr '\n' ' ')]"
body=$(tr '\n' ' ' < "$page" | grep -o '<article.*</article>' | sed 's/<[^>]*>/ /g')
echo "page body characters scanned: ${#body}"
echo "'preview' occurrences in the page body: $(printf '%s' "$body" | grep -o -i 'preview' | wc -l)"
rm -f /tmp/page-types.$$ /tmp/discovery-types.$$

echo
echo "== 6. Published Docs counts (each line is the Docs clause only) =="
for f in README.md ADOPTING.md src/docs/README.md src/docs/CAPABILITIES.md src/docs/COVERAGE.md src/docs/operations.test.ts; do
  grep -n -o -E 'Docs ships with \[[0-9]+ operations\]\([^)]*\) \([^)]*\)|\[[0-9]+ operations\]\(\./src/docs/CAPABILITIES\.md\)|Docs \([0-9]+\)|^[0-9]+ operations (across|cover)|with [0-9]+ REST methods|counts: \{ tools: [0-9]+, methods: [0-9]+ \}|`methods/`, [0-9]+|`tools/`, [0-9]+' "$f" | sed "s|^|$f:|"
done

echo
echo "== 7. Older tallies still in the tree (not changed by this pull request) =="
git grep -n -i -E '40-type|curated `?batchUpdate`? subset' -- '*.md' ':!CHANGELOG.md' | cut -c1-200
