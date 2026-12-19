#!/usr/bin/env python3
"""Compare the emitted read_slide_page_thumbnail definition and its captured REST requests
against what Google publishes.

Usage: published-check.py <wire.json> <mcp page: .html or extracted .txt> <discovery.json or excerpt>

  wire.json   the wire capture (tools/list entry plus the HTTP requests the real client sent)
  mcp page    https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/read_slide_page_thumbnail
  discovery   https://slides.googleapis.com/$discovery/rest?version=v1  (or the stored excerpt)

Prints one line per check: SAME (identical to the published text or set), DIFF (differs; the
line says how), or INFO. Exits 1 if any line is an unexpected DIFF. Expected DIFFs are the
ones the pull request declares; they are marked "declared".
"""
import html, json, re, sys

wire = json.load(open(sys.argv[1]))
raw = open(sys.argv[2], encoding="utf-8").read()
disc = json.load(open(sys.argv[3]))

def extract(page):
    page = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", page, flags=re.S)
    page = re.sub(r"</(p|div|h\d|tr|li|pre|table|section)>|<br\s*/?>", "\n", page)
    page = re.sub(r"</t[dh]>", " | ", page)
    return html.unescape(re.sub(r"<[^>]+>", "", page))

text = extract(raw) if sys.argv[2].endswith(".html") else raw
flat = re.sub(r"\s+", " ", text)
tool = wire["toolsListEntry"]
bad = 0

def line(kind, what, detail=""):
    global bad
    if kind == "DIFF":
        bad += 1
    print(f"{kind:<16}| {what}" + (f" | {detail}" if detail else ""))

def published_enum(name):
    # The enum table follows a heading that is the bare type name; rows are "VALUE | text |".
    section = re.search(rf"\n\s*{name}\s*\n(.*?)(?=\n\s*(ThumbnailSize|Output Schema)\s*\n|$)", text, re.S).group(1)
    return re.findall(r"^\s*([A-Z][A-Z0-9_]+) \|", section, re.M)

def verbatim(label, emitted):
    line("SAME" if emitted in flat else "DIFF", label, json.dumps(emitted))

# Tool name, description, hints, source.
line("SAME" if f"Tool: {tool['name']}" in flat else "DIFF", "tool name", tool["name"])
pub_desc = "Reads a thumbnail representation of a single slide page in a presentation, returning the thumbnail image URL along with its width and height dimensions."
assert pub_desc in flat
line("DIFF (declared)", "tool description", f"published {json.dumps(pub_desc)}; emitted {json.dumps(tool['description'])}")
hints = re.search(r"Destructive Hint: (\S) \| Idempotent Hint: (\S) \| Read Only Hint: (\S) \| Open World Hint: (\S)", flat).groups()
pub_hints = dict(zip(["destructiveHint", "idempotentHint", "readOnlyHint", "openWorldHint"], [h == "\u2705" for h in hints]))
line("SAME" if pub_hints == tool["annotations"] else "DIFF", "four hints", json.dumps(tool["annotations"], sort_keys=True))
src = tool["_meta"]["com.simiancraft.google-mcp/source"]
line("SAME" if src.endswith("/reference/mcp/tools_list/" + tool["name"]) else "DIFF", "source URL", src)

# Input fields.
props = tool["inputSchema"]["properties"]
pub_required = re.findall(r"(\w+) \| string Required\.", flat)
line("SAME" if list(props) == ["presentationId", "pageId", "thumbnailProperties"] else "DIFF", "input field names and order", ", ".join(props))
line("SAME" if pub_required == tool["inputSchema"]["required"] else "DIFF", "required inputs", f"published {pub_required}; emitted {tool['inputSchema']['required']}")
line("SAME" if "thumbnailProperties | object (ThumbnailProperties) Optional." in flat and "thumbnailProperties" not in tool["inputSchema"]["required"] else "DIFF", "thumbnailProperties is optional")
for name in ("presentationId", "pageId", "thumbnailProperties"):
    verbatim(f"description of {name}", props[name]["description"])
nested = props["thumbnailProperties"]["properties"]
line("SAME" if list(nested) == ["mimeType", "thumbnailSize"] else "DIFF", "ThumbnailProperties field names and order", ", ".join(nested))
mime_desc = nested["mimeType"]["description"]
line("SAME" if all(s in flat for s in mime_desc.split(". ") if s) else "DIFF", "description of mimeType (both published sentences)", json.dumps(mime_desc))
size_desc = nested["thumbnailSize"]["description"]
line("DIFF (declared)", "description of thumbnailSize", "composed from the field text and the per-value enum text; emitted " + json.dumps(size_desc))
for value, px in (("LARGE", 1600), ("MEDIUM", 800), ("SMALL", 200), ("WIDTH2000_PX", 2000)):
    pub = f"{value} | The thumbnail image width of {px}px."
    line("SAME" if pub in flat and f"{value} is {px}px" in size_desc else "DIFF", f"width stated for {value}", f"{px}px")
line("SAME" if tool["inputSchema"]["additionalProperties"] is False and props["thumbnailProperties"]["additionalProperties"] is False else "DIFF", "unknown keys rejected at both depths")

# Enums.
for field, enum_name in (("mimeType", "MimeType"), ("thumbnailSize", "ThumbnailSize")):
    pub = published_enum(enum_name)
    emitted = nested[field]["enum"]
    exposed = [v for v in pub if not v.endswith("_UNSPECIFIED")]
    withheld = [v for v in pub if v.endswith("_UNSPECIFIED")]
    line("SAME" if emitted == exposed else "DIFF", f"{enum_name} values other than *_UNSPECIFIED", f"published {pub}; emitted {emitted}")
    line("DIFF (declared)", f"{enum_name} unspecified value withheld", ", ".join(withheld))

# Output fields.
out = tool["outputSchema"]["properties"]
pub_out = re.search(r'ReadSlidePageThumbnailResponse JSON representation \| \{ (.*?) \}', flat).group(1)
pub_out = dict(re.findall(r'"(\w+)": (\w+)', pub_out))
line("SAME" if {k: v["type"] for k, v in out.items()} == pub_out else "DIFF", "output field names and types", json.dumps(pub_out))
for name in out:
    verbatim(f"description of {name}", out[name]["description"])
line("INFO", "output fields required by the emitted schema", str(tool["outputSchema"].get("required", [])) + "; the page marks none of them Required")

# REST mapping, against the discovery document.
method = disc["resources"]["presentations"]["resources"]["pages"]["methods"]["getThumbnail"] if "resources" in disc else disc["method"]
schema = disc["schemas"]["Thumbnail"] if "schemas" in disc else disc["Thumbnail"]
line("INFO", "discovery revision", str(disc.get("revision")))
template = "^/" + re.sub(r"\{\w+\}", "[^/]+", method["path"]) + "$"
requests = [r for c in wire["calls"] for r in c["requests"]]
line("SAME" if all(r["method"] == method["httpMethod"] and re.match(template, r["path"]) for r in requests) else "DIFF", f"all {len(requests)} captured requests are {method['httpMethod']} {method['path']}")
line("SAME" if wire["originsTheClientAddressed"] == [disc.get("rootUrl", "https://slides.googleapis.com/").rstrip("/")] else "DIFF", "origin addressed", ", ".join(wire["originsTheClientAddressed"]))
query_params = {k for k, v in method["parameters"].items() if v["location"] == "query"}
sent = {k for r in requests for k in r["query"]}
line("SAME" if sent == query_params else "DIFF", "query parameter names sent", f"published {sorted(query_params)}; sent {sorted(sent)}")
for field in ("mimeType", "thumbnailSize"):
    rest = method["parameters"][f"thumbnailProperties.{field}"]["enum"]
    line("SAME" if set(nested[field]["enum"]) <= set(rest) else "DIFF", f"every exposed {field} value is a discovery enum value", f"discovery {rest}")
projected = {"width": "widthPx", "height": "heightPx", "contentUrl": "contentUrl"}
line("SAME" if set(schema["properties"]) == set(projected) and set(projected.values()) == set(out) else "DIFF", "REST Thumbnail fields projected", ", ".join(f"{k} -> {v}" for k, v in projected.items()))

sys.exit(1 if bad else 0)
