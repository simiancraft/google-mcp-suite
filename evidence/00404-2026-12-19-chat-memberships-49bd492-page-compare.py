"""Compare Google's published MCP tool pages with what the Chat service serves on tools/list.

Usage: python3 -I compare.py <dir of page text extracts> <wire.json> <capture commit>
The page extracts are the article text of
https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/<tool>.
Every verdict cell is computed here, not typed by hand.
"""
import json, re, sys

pages, wire_path, commit = sys.argv[1], sys.argv[2], sys.argv[3]
wire = {t['name']: t for t in json.load(open(wire_path))['tools']}
TOOLS = ['list_memberships', 'add_membership', 'update_membership', 'remove_membership']
HINTS = [('Read Only Hint', 'readOnlyHint'), ('Destructive Hint', 'destructiveHint'),
         ('Idempotent Hint', 'idempotentHint'), ('Open World Hint', 'openWorldHint')]

def representation(block):
    m = re.search(r'JSON representation\s*\|\s*(\{.*?\n\})', block, re.S)
    return re.findall(r'"(\w+)":', m.group(1)) if m else []

def fields(block):
    out = {}
    m = re.search(r'\| Fields\n(.*?)(?=\n[A-Z]\w+\n(?:[A-Z]| \| )|\Z)', block, re.S)
    if not m: return out
    for name, desc in re.findall(r' \| (\w+)(?:\[\])?\n \| \n[^\n]+\n([^\n]+)', m.group(1)):
        out[name] = desc
    return out

def enum(text, name):
    m = re.search(r'\n' + name + r'\n[^\n]*\n \| Enums\n((?: \| [^\n]*\n?)+)', text)
    return re.findall(r' \| ([A-Z_]+)\n', m.group(1) + '\n')[:] if m else []

def mark(ok): return 'match' if ok else '**MISMATCH**'

lines = [f'# Published tool pages against the served `tools/list`', '',
         f'Served surface captured at `{commit}`. Pages fetched 2026-12-19 from',
         '`https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/<tool>`.', '']
bad = 0
for tool in TOOLS:
    text = open(f'{pages}/{tool}.txt', encoding='utf-8').read()
    updated = open(f'{pages}/{tool}.updated', encoding='utf-8').read().strip()
    inp = text[text.index('Input Schema'):text.index('Output Schema')]
    outp = text[text.index('Output Schema'):text.index('Tool Annotations')]
    w = wire[tool]
    pub_in = representation(inp)
    pub_fields = fields(inp)
    pub_required = sorted(n for n, d in pub_fields.items() if d.startswith('Required.'))
    w_in = list(w['inputSchema']['properties'])
    w_required = sorted(w['inputSchema'].get('required', []))
    pub_out = representation(outp)
    w_out = list(w['outputSchema']['properties'])
    hint_line = re.search(r'Destructive Hint:[^\n]+', text).group(0)
    pub_hints = {key: ('\u2705' in re.search(label + r': (\S+)', hint_line).group(1)) for label, key in HINTS}
    checks = [
        ('wire name', tool, w['name'], tool == w['name']),
        ('input fields', ', '.join(pub_in), ', '.join(w_in), pub_in == w_in),
        ('required inputs', ', '.join(pub_required), ', '.join(w_required), pub_required == w_required),
        ('output fields (top level)', ', '.join(pub_out) or '(none)', ', '.join(w_out) or '(none)', pub_out == w_out),
    ] + [(key, str(pub_hints[key]).lower(), str(w['annotations'][key]).lower(), pub_hints[key] == w['annotations'][key]) for _, key in HINTS] + [
        ('source citation', f'.../tools_list/{tool}', w['_meta']['com.simiancraft.google-mcp/source'].replace('https://developers.google.com/workspace/chat/api/reference/mcp', '...'),
         w['_meta']['com.simiancraft.google-mcp/source'].endswith(f'/mcp/tools_list/{tool}')),
    ]
    lines += [f'## {tool}', '', f'Page {updated}.', '', '| Aspect | Published | Served | Verdict |', '| --- | --- | --- | --- |']
    for aspect, pub, served, ok in checks:
        bad += not ok
        lines.append(f'| {aspect} | `{pub}` | `{served}` | {mark(ok)} |')
    lines.append('')

# Shared nested shapes, published once per page; read from list_memberships, which carries all of them.
text = open(f'{pages}/list_memberships.txt', encoding='utf-8').read()
member = wire['list_memberships']['outputSchema']['properties']['memberships']['items']
group = wire['list_memberships']['outputSchema']['properties']['groupMemberships']['items']
def shape(name):
    m = re.search(r'\n' + name + r'\n \| JSON representation\n \| \n(\{.*?\n\})', text, re.S)
    return re.findall(r'"(\w+)":', m.group(1))
nested = [
    ('Membership fields', shape('Membership'), list(member['properties'])),
    ('User fields', shape('User'), list(member['properties']['member']['properties'])),
    ('GroupMembership fields', shape('GroupMembership'), list(group['properties'])),
]
lines += ['## Nested shapes', '', '| Shape | Published | Served | Verdict |', '| --- | --- | --- | --- |']
for name, pub, served in nested:
    ok = pub == served
    bad += not ok
    lines.append(f"| {name} | `{', '.join(pub)}` | `{', '.join(served)}` | {mark(ok)} |")
lines.append('')

# Enums: the served enums are expected to be the published ones minus the *_UNSPECIFIED member.
enums = [
    ('MembershipFilter (input)', enum(text, 'MembershipFilter'), wire['list_memberships']['inputSchema']['properties']['membershipFilter']['enum']),
    ('Role (input and output)', enum(text, 'Role'), wire['update_membership']['inputSchema']['properties']['role']['enum']),
    ('State (output)', enum(text, 'State'), member['properties']['state']['enum']),
    ('UserType (output)', enum(text, 'UserType'), member['properties']['member']['properties']['userType']['enum']),
]
lines += ['## Enums', '', 'The served enums leave out each `*_UNSPECIFIED` member on purpose (EXTENDING.md, Enum policy).', '',
          '| Enum | Published | Served | Published minus served | Verdict |', '| --- | --- | --- | --- | --- |']
for name, pub, served in enums:
    missing = [v for v in pub if v not in served]
    extra = [v for v in served if v not in pub]
    ok = not extra and len(missing) == 1 and missing[0].endswith('_UNSPECIFIED')
    bad += not ok
    lines.append(f"| {name} | `{', '.join(pub)}` | `{', '.join(served)}` | `{', '.join(missing)}` | {'only the unspecified member differs' if ok else '**MISMATCH**'} |")
lines += ['', f'Mismatches: {bad}.', '']
print('\n'.join(lines))
sys.exit(1 if bad else 0)
