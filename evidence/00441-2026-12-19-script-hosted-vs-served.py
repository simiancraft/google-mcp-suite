#!/usr/bin/env python3
"""Compare Google's hosted Chat MCP tool pages with what this server serves.

usage: hosted-vs-served.py <wire-probe.json>
Fetches the two hosted reference pages, reads the input fields, output fields,
enum values, the four tool-annotation hints, and the OAuth scope from each, and
compares them with the tools/list entries captured by wire-probe.ts.
"""
import html, json, re, sys, urllib.request, datetime

BASE = 'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/'
served = {t['name']: t for t in json.load(open(sys.argv[1]))['tools/list: the two entries under proof']}

def page_text(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (docs-check)'})
    s = urllib.request.urlopen(req).read().decode('utf-8')
    s = s[s.find('devsite-article-body'):]
    s = re.sub(r'<(script|style)[^>]*>.*?</\1>', '', s, flags=re.S)
    s = re.sub(r'<[^>]+>', '\n', s)
    return [l.strip() for l in html.unescape(s).split('\n') if l.strip()]

def section(lines, start, stops):
    i = lines.index(start)
    j = min([lines.index(s, i + 1) for s in stops if s in lines[i + 1:]] or [len(lines)])
    return lines[i + 1:j]

def fields(sec):
    text = ' '.join(sec)
    rep = text[text.index('{'):text.index('}')]
    return re.findall(r'"\s*(\w+)\s*"\s*:', rep)

def enums(lines, name):
    idxs = [i for i, l in enumerate(lines) if l == name and i + 2 < len(lines) and lines[i + 2] == 'Enums']
    vals = []
    for l in lines[idxs[0] + 3:]:
        if re.fullmatch(r'[A-Z][A-Z_]+', l): vals.append(l)
        elif l in ('MuteSetting', 'FollowState', 'NotificationSetting', 'Tool Annotations', 'Output Schema'): break
    return vals

report = {'fetched': datetime.date.today().isoformat(), 'tools': {}}
ok = True
for name, tool in served.items():
    url = BASE + name
    lines = page_text(url)
    hosted_in = fields(section(lines, 'Input Schema', ['Output Schema', 'Tool Annotations']))
    hosted_out = fields(section(lines, 'Output Schema', ['Tool Annotations']))
    hint_line = next(l for l in lines if l.startswith('Destructive Hint:'))
    hosted_hints = {k.strip(): v.strip() == '\u2705' for k, v in (p.split(':') for p in hint_line.split('|'))}
    hosted_hints = {
        'readOnlyHint': hosted_hints['Read Only Hint'], 'destructiveHint': hosted_hints['Destructive Hint'],
        'idempotentHint': hosted_hints['Idempotent Hint'], 'openWorldHint': hosted_hints['Open World Hint'],
    }
    scope = [l for l in lines if l.startswith('https://www.googleapis.com/auth/')]
    props = {**tool['outputSchema']['properties'], **tool['inputSchema']['properties']}
    enum_rows = {}
    for field, enum_name in (('notificationSetting', 'NotificationSetting'), ('muteSetting', 'MuteSetting'), ('followState', 'FollowState')):
        hosted_vals = enums(lines, enum_name)
        concrete = [v for v in hosted_vals if not v.endswith('_UNSPECIFIED')]
        enum_rows[field] = {'hosted': hosted_vals, 'served': props[field]['enum'],
                            'served_equals_hosted_minus_unspecified': props[field]['enum'] == concrete}
    row = {
        'page': url,
        'title_on_page': ' '.join(lines[lines.index('Tool:'):lines.index('Tool:') + 2]) if 'Tool:' in lines else next(l for l in lines if l.startswith('Tool:')),
        'input_fields': {'hosted': hosted_in, 'served': list(tool['inputSchema']['properties']),
                         'match': hosted_in == list(tool['inputSchema']['properties'])},
        'input_required': {'hosted': 'every field Optional', 'served': tool['inputSchema'].get('required', [])},
        'output_fields': {'hosted': hosted_out, 'served': list(tool['outputSchema']['properties']),
                          'match': hosted_out == list(tool['outputSchema']['properties'])},
        'enums': enum_rows,
        'hints': {'hosted': hosted_hints, 'served': tool['annotations'], 'match': hosted_hints == tool['annotations']},
        'source_meta_is_page': tool['_meta']['com.simiancraft.google-mcp/source'] == url,
        'hosted_scope': scope,
    }
    ok = ok and row['input_fields']['match'] and row['output_fields']['match'] and row['hints']['match'] \
        and row['source_meta_is_page'] and all(e['served_equals_hosted_minus_unspecified'] for e in enum_rows.values()) \
        and row['input_required']['served'] == []
    report['tools'][name] = row
report['all_match'] = ok
print(json.dumps(report, indent=2, ensure_ascii=False))
sys.exit(0 if ok else 1)
