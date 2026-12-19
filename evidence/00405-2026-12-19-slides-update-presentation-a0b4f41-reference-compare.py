"""Compare Google's update_presentation MCP tool page with the Slides v1 discovery document.

Usage:
  curl -sL -o page.html 'https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/update_presentation'
  curl -sL -o discovery.json 'https://slides.googleapis.com/$discovery/rest?version=v1'
  python3 -I reference-compare.py page.html discovery.json
"""
import hashlib
import html
import json
import re
import sys

page_path, discovery_path = sys.argv[1], sys.argv[2]
raw = open(page_path, encoding="utf-8").read()
s = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", raw, flags=re.S)
m = re.search(r'<div class="devsite-article-body.*?</article>', s, flags=re.S)
body = m.group(0) if m else s
t = re.sub(r"<(h[1-6])[^>]*>", "\n\n#### ", body)
t = re.sub(r"<(br|/p|/tr|/li|/div|/pre|/h[1-6])[^>]*>", "\n", t)
t = re.sub(r"<(td|th)[^>]*>", " | ", t)
t = re.sub(r"<[^>]+>", "", t)
t = html.unescape(t)
t = re.sub(r"[ \t]+", " ", t)
lines = [line for line in re.sub(r"\n\s*\n+", "\n", t).split("\n")]


def section(title, stop_titles):
    start = next(i for i, line in enumerate(lines) if line.strip() == "#### " + title)
    out = []
    for line in lines[start:]:
        if out and line.startswith("####") and line.strip()[5:] in stop_titles:
            break
        out.append(line.rstrip())
    return "\n".join(out)


print("page sha256:", hashlib.sha256(raw.encode("utf-8")).hexdigest())
print("\n===== tool page: opening lines =====")
print("\n".join(lines[1:4]))
print("\n===== tool page: Input Schema =====")
print(section("Input Schema", {"Struct"}))
print("\n===== tool page: WriteControl =====")
print(section("WriteControl", {"NullValue"}))
print("\n===== tool page: Output Schema =====")
print(section("Output Schema", {"Struct"}))
print("\n===== tool page: Tool Annotations and Authorization Scopes =====")
tail = section("Tool Annotations", set())
print(tail[: tail.index("Send feedback")].rstrip() if "Send feedback" in tail else tail)

end = next(i for i, line in enumerate(lines) if "following code sample" in line)
page_kinds = [
    re.match(r"^ ?([a-zA-Z]+):", line).group(1)
    for line in lines[2:end]
    if re.search(r"Schema:\s*$", line) and re.match(r"^ ?[a-zA-Z]+:", line)
]
d = json.load(open(discovery_path))
rest_kinds = set(d["schemas"]["Request"]["properties"])
p = set(page_kinds)
method = d["resources"]["presentations"]["methods"]["batchUpdate"]
print("\n===== request kinds: tool page versus REST discovery =====")
print("discovery revision:", d["revision"])
print("tool page request kinds:", len(page_kinds), "(distinct:", str(len(p)) + ")")
print("discovery Request kinds:", len(rest_kinds))
print("in common:", len(p & rest_kinds))
print("tool page only:", sorted(p - rest_kinds))
print("discovery only:", sorted(rest_kinds - p))
print("\n===== discovery: presentations.batchUpdate =====")
print(method["httpMethod"], method["path"])
print("description:", method["description"])
print("request fields:", sorted(d["schemas"]["BatchUpdatePresentationRequest"]["properties"]))
print("response fields:", sorted(d["schemas"]["BatchUpdatePresentationResponse"]["properties"]))
print("WriteControl fields:", sorted(d["schemas"]["WriteControl"]["properties"]))
