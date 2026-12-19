#!/usr/bin/env bash
# usage: ga-pages-compare.sh <head-tools-list.json> [base-tools-list.json]
# Downloads Google's GA Gmail MCP tool index and the eleven tool pages into a fresh temp folder, then
# compares each page's annotation hints, field names, and enum values with the tools/list capture of the
# head server. Run from the folder holding 00457-2026-12-19-page-text.py, 00457-2026-12-19-hints-compare.mjs, 00457-2026-12-19-fields-compare.mjs, and enums-compare.mjs.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
head_list=$(realpath "$1")
base_list=${2:+$(realpath "$2")}
pages=$(mktemp -d); text=$(mktemp -d)
root=https://developers.google.com/workspace/gmail/api/reference/mcp
names="get_message get_draft send_message update_draft update_label create_filter list_filters trash_message trash_thread untrash_message untrash_thread"
echo "fetched: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "head capture: $(grep -m1 '"commit"' "$head_list" | tr -d ' ,')"
curl -sfL -A 'Mozilla/5.0 (compatible; docs-fetch)' -o "$pages/_index.html" "$root"
for n in $names; do
  curl -sfL -A 'Mozilla/5.0 (compatible; docs-fetch)' -o "$pages/$n.html" "$root/tools_list/$n"
  python3 -I "$here/00457-2026-12-19-page-text.py" "$pages/$n.html" | sed -e 's/^[ \t]*//' | grep -v '^$' > "$text/$n.txt"
done
echo "pages: $root (index) and $root/tools_list/<name> for: $names"
echo; echo "== the GA tool index against the tool-sourced operations =="
grep -o 'reference/mcp/tools_list/[a-z_]*' "$pages/_index.html" | sed 's#.*/##' | sort -u > "$text/_names"
node -e '
const fs = require("fs");
const ga = fs.readFileSync(process.argv[1], "utf8").trim().split("\n").filter(Boolean);
const KEY = "com.simiancraft.google-mcp/source";
console.log(`tool pages linked from the index: ${ga.length}`);
for (const file of process.argv.slice(2)) {
  const snap = JSON.parse(fs.readFileSync(file, "utf8"));
  const tools = snap.tools.filter((t) => String(t._meta[KEY]).includes("/reference/mcp/")).map((t) => t.name);
  console.log(`${snap.commit}: ${tools.length} tool-sourced operations | GA names not served as tools: ${ga.filter((n) => !tools.includes(n)).join(", ") || "(none)"} | tool-sourced names not on the GA list: ${tools.filter((n) => !ga.includes(n)).join(", ") || "(none)"}`);
}' "$text/_names" ${base_list:+"$base_list"} "$head_list"
echo; echo "== annotation hints: page against wire =="
node "$here/00457-2026-12-19-hints-compare.mjs" "$text" "$head_list"
echo; echo "== field names: page JSON representation against wire schema properties =="
node "$here/00457-2026-12-19-fields-compare.mjs" "$text" "$head_list"
echo; echo "== enum values: page against wire =="
node "$here/00457-2026-12-19-enums-compare.mjs" "$text" "$head_list"
echo; echo "== defaults and limits the pages state, quoted from the page text =="
grep -h -o 'Defaults to PLAIN_TEXT\.' "$text/get_message.txt" | head -1 | sed 's/^/get_message messageFormat: /'
grep -h -o 'Defaults to PLAIN_TEXT\.' "$text/get_draft.txt" | head -1 | sed 's/^/get_draft messageFormat: /'
grep -h -o 'If unspecified, defaults to 20\. The maximum allowed value is 50\.' "$text/list_filters.txt" | sed 's/^/list_filters pageSize: /'
grep -h -o 'Required if draftId is not provided\.' "$text/send_message.txt" | sed 's/^/send_message to: /'
grep -h -o 'Ignored if draftId is provided\. Defaults to false\.' "$text/send_message.txt" | sed 's/^/send_message includeSignature: /'
grep -h -o 'Returns a Message object with the id, threadId, and viewUrl (if available) fields populated (plus labelIds when draftId is provided)\.' "$text/send_message.txt" | sed 's/^/send_message output: /'
grep -h -o 'If omitted or empty, the existing recipients are preserved\.' "$text/update_draft.txt" | head -1 | sed 's/^/update_draft to, cc, bcc: /'
grep -h -o 'if only one is provided, the other is cleared to keep content in sync' "$text/update_draft.txt" | sed 's/^/update_draft body and htmlBody: /'
rm -rf "$pages" "$text"
