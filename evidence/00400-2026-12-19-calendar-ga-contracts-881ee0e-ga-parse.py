"""Parse Google MCP tool reference pages into a JSON field inventory.

Usage:  python3 -I ga-parse.py <tool>.html [...] > ga-fields.json

Each input is the saved HTML of
https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/<tool>.
Output: {tool: {annotations, input: {root, messages, enums}, output: {...}}}.
A message is its Fields table: name, repeated, type, ref, required,
deprecated, outputOnly, values (from a "Possible values are:" list), desc.
Self-check: every message's Fields table must name the same keys, in the same
order, as its "JSON representation" block; the script exits 1 otherwise.
"""
import json, os, re, sys
from html.parser import HTMLParser

class P(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []; self.depth = 0; self.skip = 0; self.inpre = 0
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ('script', 'style', 'devsite-feedback', 'devsite-toc'): self.skip += 1
        if tag == 'pre': self.inpre += 1
        if tag in ('h1','h2','h3','h4','h5'): self.out.append('\n\n' + '#' * int(tag[1]) + ' ')
        elif tag in ('p','div','tr','li','section','br','table'): self.out.append('\n')
        elif tag in ('td','th'): self.out.append(' | ')
    def handle_endtag(self, tag):
        if tag in ('script', 'style', 'devsite-feedback', 'devsite-toc'): self.skip -= 1
        if tag == 'pre': self.inpre -= 1; self.out.append('\n')
    def handle_data(self, d):
        if self.skip: return
        self.out.append(d if self.inpre else re.sub(r'\s+', ' ', d))

def article_text(path):
    src = open(path, encoding='utf-8').read()
    m = re.search(r'<article[^>]*>(.*?)</article>', src, re.S)
    p = P(); p.feed(m.group(1) if m else src)
    t = ''.join(p.out)
    t = re.sub(r'[ \t]+\n', '\n', t); t = re.sub(r'\n{3,}', '\n\n', t)
    return t.strip() + '\n'


FIELD = re.compile(r'^  \| ([A-Za-z_][A-Za-z0-9_]*)(\[\])?\s*(\|)?\s*$')
TYPE = re.compile(r'^(string|integer|boolean|number|object|enum)(?: \(([^)]+)\))?')
VALUE = re.compile(r'^\s*([A-Za-z_][A-Za-z0-9_]*) - ')

def parse_part(text):
    sections = re.split(r'^### ', text, flags=re.M)[1:]
    messages, enums, root = {}, {}, None
    for sec in sections:
        name, _, body = sec.partition('\n')
        name = name.strip()
        if '  | Enums' in body:
            enums[name] = re.findall(r'^  \| ([A-Z][A-Z0-9_]*)\s+\|', body.split('  | Enums', 1)[1], flags=re.M)
            continue
        if '  | Fields' not in body:
            continue
        if root is None:
            root = name
        lines = body.split('  | Fields', 1)[1].split('\n')
        fields, i = [], 0
        while i < len(lines):
            m = FIELD.match(lines[i])
            if not m or lines[i].startswith('  | Union field'):
                i += 1
                continue
            fname, repeated, closed = m.group(1), bool(m.group(2)), m.group(3)
            deprecated = False
            i += 1
            if not closed and i < len(lines) and lines[i].startswith('(deprecated)'):
                deprecated = True
                i += 1
            tm = TYPE.match(lines[i]) if i < len(lines) else None
            ftype = tm.group(1) if tm else lines[i].strip()
            ref = tm.group(2) if tm and tm.group(1) in ('object', 'enum') else None
            i += 1
            desc = []
            while i < len(lines) and not lines[i].startswith('  |') and not lines[i].startswith('Union field'):
                if lines[i].strip():
                    desc.append(lines[i].strip())
                i += 1
            d = ' '.join(desc)
            values = [VALUE.match(x).group(1) for x in desc if VALUE.match(x)] if 'Possible values are' in d else []
            fields.append({
                'name': fname, 'repeated': repeated, 'type': ftype, 'ref': ref,
                'required': d.startswith('Required.') or 'This item is deprecated! Required.' in d,
                'deprecated': deprecated or 'This item is deprecated!' in d,
                'outputOnly': 'Output only.' in d,
                'values': values, 'desc': d,
            })
        rep = body.split('  | Fields', 1)[0]
        keys = re.findall(r'^  "([A-Za-z_][A-Za-z0-9_]*)":', rep, flags=re.M)
        if keys != [f['name'] for f in fields]:
            sys.stderr.write('SELF-CHECK MISMATCH %s: json=%s fields=%s\n' % (name, keys, [f['name'] for f in fields]))
            bad.append(name)
        messages[name] = fields
    return {'root': root, 'messages': messages, 'enums': enums}

out = {}
bad = []
for path in sys.argv[1:]:
    tool = os.path.basename(path).rsplit('.', 1)[0]
    t = article_text(path)
    inp = t.split('\n## Input Schema', 1)[1].split('\n## Output Schema', 1)[0]
    outp = t.split('\n## Output Schema', 1)[1].split('\n### Tool Annotations', 1)[0]
    hints = dict((k.strip(), v == '✅') for k, v in re.findall(r'(Destructive Hint|Idempotent Hint|Read Only Hint|Open World Hint): (✅|❌)', t))
    out[tool] = {
        'annotations': {
            'readOnlyHint': hints['Read Only Hint'], 'destructiveHint': hints['Destructive Hint'],
            'idempotentHint': hints['Idempotent Hint'], 'openWorldHint': hints['Open World Hint'],
        },
        'input': parse_part(inp), 'output': parse_part(outp),
    }
json.dump(out, sys.stdout, indent=1, ensure_ascii=False)
sys.stderr.write('self-check: %d message tables disagree with their JSON representation\n' % len(bad))
sys.exit(1 if bad else 0)
