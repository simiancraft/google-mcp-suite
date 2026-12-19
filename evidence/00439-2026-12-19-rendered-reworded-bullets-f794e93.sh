#!/usr/bin/env bash
# The two bullets f7b4bea reworded, as GitHub renders them at the head: each is
# one list item, the new link resolves to a heading that exists, and no marker
# text shows. Read-only: two GETs against the contents API.
# Usage: HEAD_SHA=<sha> ./rendered-reworded-bullets.sh
set -u
REPO=${REPO:-simiancraft/google-mcp-suite}
HEAD_SHA=${HEAD_SHA:?}
W=$(mktemp -d)
html() { gh api "repos/$REPO/contents/$1?ref=$HEAD_SHA" -H 'Accept: application/vnd.github.html'; }
echo "# The two reworded bullets as GitHub renders them"
echo "# head: $HEAD_SHA"
echo "# method: gh api 'repos/$REPO/contents/<doc>?ref=<sha>' -H 'Accept: application/vnd.github.html'"
echo "# fetched: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
html ADOPTING.md > "$W/adopting.html"; html README.md > "$W/readme.html"
python3 -I - "$W/adopting.html" "$W/readme.html" <<'PY'
import re, sys, html
adopting, readme = (open(p, encoding="utf-8").read() for p in sys.argv[1:3])
def items(doc, needle):
    return [m for m in re.findall(r"<li>.*?</li>", doc, re.S) if needle in m]
def text(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip()
for name, doc, needle in (("ADOPTING.md", adopting, "MCP and then some."), ("README.md", readme, "REST plus MCP in one surface.")):
    found = items(doc, needle)
    print(f"\n## {name}: list items holding '{needle}': {len(found)}")
    for it in found:
        print("  visible text: " + text(it))
        for href, label in re.findall(r'<a href="([^"]+)"[^>]*>(.*?)</a>', it, re.S):
            print(f"  link: [{text(label)}] -> {href}")
        print(f"  marker text in the item ('count:' or '<!--'): {len(re.findall(r'count:|&lt;!--', it))}")
print("\n## README.md headings the new and existing links point at")
for anchor in ("what-it-does", "services", "mcp-and-then-some"):
    heads = re.findall(r'<h2[^>]*>((?:(?!</h2>).)*)</h2>\s*<a id="user-content-%s"' % anchor, readme, re.S)
    ids = len(re.findall(r'id="user-content-%s"' % anchor, readme))
    print(f"  #{anchor}: elements with id user-content-{anchor}: {ids}; heading text: {[text(h) for h in heads]}")
PY
