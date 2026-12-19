#!/usr/bin/env python3
"""Check that every sentence the unit test pins in create_conversation's descriptions (the
confirmation requirements, and what the tool does to its inputs) is present in the tools/list
entry the server serves, not only in the zod source.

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
    ("inputSchema.properties.members.description", props["members"].get("description", ""),
     "The account's own address is left out if it is listed, before the members are counted."),
    ("inputSchema.properties.members.description", props["members"].get("description", ""),
     "Case never sets two addresses apart, and neither do the dots in a gmail.com address; on any other domain dots do."),
    ("inputSchema.properties.externalUserAllowed.description", props["externalUserAllowed"].get("description", ""),
     "It is not sent for a consumer (gmail.com) account"),
    ("inputSchema.properties.historyOn.description", props["historyOn"].get("description", ""),
     "A direct message is never changed"),
    ("description", tool.get("description", ""),
     "The history of a direct message is never written"),
]
failed = 0
print(f"# served tool: {tool['name']}")
for where, text, sentence in CHECKS:
    present = sentence in text
    failed += 0 if present else 1
    print(f"{'ok  ' if present else 'FAIL'} {where}\n       contains: {sentence}")
print(f"\n# ALL {len(CHECKS)} SENTENCES ARE SERVED" if failed == 0 else f"\n# {failed} MISSING")
sys.exit(0 if failed == 0 else 1)
