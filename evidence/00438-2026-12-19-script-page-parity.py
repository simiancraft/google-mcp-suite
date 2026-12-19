#!/usr/bin/env python3
"""Compare the hosted search_conversations page (as text) with the tool definition the suite serves.

Usage: page-parity.py <hosted-page.txt> <tool-definition.json>
Exits non-zero on any difference that is not listed under KNOWN.
"""
import json
import re
import sys

page = open(sys.argv[1], encoding="utf-8").read()
tool = json.load(open(sys.argv[2], encoding="utf-8"))
lines = [line.strip() for line in page.split("\n")]


def representation(after: str) -> dict:
    """The name -> type pairs of the 'JSON representation' block that follows the heading `after`."""
    start = lines.index(after)
    opening = lines.index("{", start)
    fields, depth, i = {}, 0, opening
    while True:
        line = lines[i]
        match = re.match(r'"(\w+)":\s*(.*?),?$', line)
        if match and depth == 1:
            name, kind = match.group(1), match.group(2)
            if kind in ("[", "{"):
                inner = lines[i + 1].rstrip(",")
                inner = lines[i + 2].rstrip(",") if inner == "{" else inner
                kind = f"array of {inner}" if kind == "[" else inner
            fields[name] = kind
        depth += line.count("{") + line.count("[") - line.count("}") - line.count("]")
        i += 1
        if depth == 0:
            return fields


def served(schema: dict) -> dict:
    out = {}
    for name, node in schema["properties"].items():
        if node.get("type") == "array":
            items = node["items"]
            inner = "object (Conversation)" if items.get("type") == "object" else items["type"]
            out[name] = f"array of {inner}"
        elif "enum" in node:
            out[name] = "enum (ConversationType)"
        else:
            out[name] = node["type"]
    return out


failures = 0


def compare(title: str, hosted: dict, ours: dict, alias=lambda kind: kind):
    global failures
    print(f"\n## {title}")
    print(f"{'wire name':<22}{'hosted page':<28}{'served':<28}verdict")
    for name in list(hosted) + [n for n in ours if n not in hosted]:
        h, o = hosted.get(name, "(absent)"), ours.get(name, "(absent)")
        same = alias(h) == o
        failures += 0 if same else 1
        print(f"{name:<22}{h:<28}{o:<28}{'same' if same else 'DIFFERENT'}")
    order_same = list(hosted) == list(ours)
    failures += 0 if order_same else 1
    print(f"field order: {'same' if order_same else 'DIFFERENT'}")


compare("Input (SearchConversationsRequest)", representation("SearchConversationsRequest"), served(tool["inputSchema"]))
required = tool["inputSchema"].get("required", [])
print(f"required inputs served: {required} (the page marks every input Optional)")
failures += 1 if required else 0
strict = tool["inputSchema"].get("additionalProperties") is False
print(f"unknown input keys rejected (additionalProperties false): {strict}")
failures += 0 if strict else 1

compare("Output (SearchConversationsResponse)", representation("SearchConversationsResponse"), served(tool["outputSchema"]))
conversation = tool["outputSchema"]["properties"]["conversations"]["items"]
# The page types lastActiveTimestamp as 'string (Timestamp format)'; on the wire that is a string.
compare(
    "Output (Conversation)",
    representation("Conversation"),
    served(conversation),
    alias=lambda kind: "string" if kind.startswith("string") else kind,
)

print("\n## Tool annotations")
row = next(line for line in lines if line.startswith("Destructive Hint:"))
print(f"hosted page: {row}")
hosted_hints = {
    key: ("✅" in value)
    for key, value in (part.split(":") for part in row.split("|"))
    for key in [key.strip()]
}
names = {
    "Read Only Hint": "readOnlyHint",
    "Destructive Hint": "destructiveHint",
    "Idempotent Hint": "idempotentHint",
    "Open World Hint": "openWorldHint",
}
for label, key in names.items():
    same = hosted_hints[label] == tool["annotations"][key]
    failures += 0 if same else 1
    print(f"{key:<18}hosted {str(hosted_hints[label]):<7}served {str(tool['annotations'][key]):<7}{'same' if same else 'DIFFERENT'}")
extra = sorted(set(tool["annotations"]) - set(names.values()))
print(f"annotation keys served beyond the four: {extra}")
failures += 1 if extra else 0

print("\n## Name and citation")
print(f"wire name: {tool['name']}")
source = tool["_meta"]["com.simiancraft.google-mcp/source"]
cited = source.endswith("/reference/mcp/tools_list/search_conversations")
failures += 0 if cited and tool["name"] == "search_conversations" else 1
print(f"source: {source} ({'the hosted page' if cited else 'NOT the hosted page'})")

print("\n## KNOWN difference (reported, not counted)")
start = lines.index("Enums")
hosted_enum = [line for line in lines[start + 1 : start + 9] if re.fullmatch(r"[A-Z_]+", line)]
ours_enum = conversation["properties"]["conversationType"]["enum"]
print(f"ConversationType on the page: {hosted_enum}")
print(f"ConversationType served:      {ours_enum}")
missing = [value for value in hosted_enum if value not in ours_enum]
added = [value for value in ours_enum if value not in hosted_enum]
print(f"on the page but not served: {missing}; served but not on the page: {added}")
failures += 0 if missing == ["CONVERSATION_TYPE_UNSPECIFIED"] and not added else 1

print(f"\n# {'PARITY HOLDS (one known difference above)' if failures == 0 else f'{failures} UNEXPECTED DIFFERENCE(S)'}")
sys.exit(0 if failures == 0 else 1)
