"""Validate a server.json against the MCP registry JSON Schema, with negative controls."""
import copy
import json
import sys
from importlib.metadata import version

from jsonschema import Draft7Validator

schema_path, entry_path = sys.argv[1], sys.argv[2]
with open(schema_path) as f:
    schema = json.load(f)
with open(entry_path) as f:
    entry = json.load(f)

validator = Draft7Validator(schema)


def errors(doc):
    return sorted(f"{'/'.join(map(str, e.absolute_path)) or '(root)'}: {e.message[:110]}" for e in validator.iter_errors(doc))


print(f"jsonschema {version('jsonschema')}; schema $id {schema.get('$id')}")
print(f"entry $schema  {entry['$schema']}")
found = errors(entry)
print(f"server.json: {len(found)} error(s)")
for line in found:
    print("  ", line)

long = copy.deepcopy(entry)
long["description"] = "x" * 120
no_transport = copy.deepcopy(entry)
del no_transport["packages"][0]["transport"]
bad_name = copy.deepcopy(entry)
bad_name["name"] = "google-mcp-suite"
for label, doc in (("120-character description", long), ("package without transport", no_transport), ("name without a namespace", bad_name)):
    found = errors(doc)
    print(f"negative control, {label}: {len(found)} error(s)")
    for line in found:
        print("  ", line)

sys.exit(1 if errors(entry) else 0)
