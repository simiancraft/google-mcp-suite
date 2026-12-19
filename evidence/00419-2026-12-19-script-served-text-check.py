#!/usr/bin/env python3
"""Check that the wording which carries create_conversation's confirmation and caller-exclusion
rules is present in the tools/list entry the server serves, not only in the zod source.

Usage: served-text-check.py <served-tool-definition.json>   (written by the wire probe from tools/list)
"""
import json
import sys

tool = json.load(open(sys.argv[1], encoding="utf-8"))
props = tool["inputSchema"]["properties"]
CHECKS = [
    ("inputSchema.properties.externalUserAllowed.description", props["externalUserAllowed"].get("description", ""),
     "Setting this to true always requires the user's confirmation first."),
    ("inputSchema.properties.historyOn.description", props["historyOn"].get("description", ""),
     "Setting either value always requires the user's confirmation first."),
    ("inputSchema.properties.members.description", props["members"].get("description", ""),
     "Email addresses of the people to add, excluding the caller,"),
    ("description", tool.get("description", ""),
     "Confirm with the user before setting externalUserAllowed to true or giving historyOn."),
]
failed = 0
print(f"# served tool: {tool['name']}")
for where, text, sentence in CHECKS:
    present = sentence in text
    failed += 0 if present else 1
    print(f"{'ok  ' if present else 'FAIL'} {where}\n       contains: {sentence}")
print(f"\n# {'ALL FOUR SENTENCES ARE SERVED' if failed == 0 else f'{failed} MISSING'}")
sys.exit(0 if failed == 0 else 1)
