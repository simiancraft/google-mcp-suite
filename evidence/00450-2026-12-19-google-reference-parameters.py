import json, re, sys, hashlib, html, subprocess, datetime
ref = sys.argv[1]; repo = sys.argv[2]
raw = open(f'{ref}/discovery.json','rb').read()
d = json.loads(raw)
print('# Calendar watch methods: what Google\'s two reference surfaces list, and what this repository registers')
print(f'# captured {datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}; public pages, no credentials')
print(f'# code under proof: {subprocess.check_output(["git","-C",repo,"rev-parse","HEAD"]).decode().strip()}')
print()
print('## Discovery document: https://www.googleapis.com/discovery/v1/apis/calendar/v3/rest')
print(f'revision {d.get("revision")}  sha256 of the fetched document: {hashlib.sha256(raw).hexdigest()}')
print()
watches = []
for rname, r in sorted(d['resources'].items()):
    for mname, m in sorted(r['methods'].items()):
        if mname in ('watch', 'stop'):
            watches.append(f'{rname}.{mname}')
            print(f'{rname}.{mname}: {m["httpMethod"]} {m["path"]}')
            for p, spec in sorted(m.get('parameters', {}).items()):
                extra = f' enum {json.dumps(sorted(spec["enum"]))}' if 'enum' in spec else ''
                print(f'    {p} ({spec["location"]}, {spec["type"]}{", required" if spec.get("required") else ""}){extra}')
            print()
print(f'every method named watch or stop in the document: {", ".join(watches)}')
print()
print('## Reference pages: the Parameters section of each page, tags stripped')
for rname in ('calendarList', 'settings'):
    page = open(f'{ref}/{rname}.html', encoding='utf-8', errors='replace').read()
    m = re.search(r'<h3[^>]*id="parameters"[^>]*>.*?</table>', page, re.S)
    section = m.group(0) if m else ''
    text = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', section))).strip()
    rows = len(re.findall(r'<tr', section))
    print(f'https://developers.google.com/workspace/calendar/api/v3/reference/{rname}/watch')
    print(f'    Parameters section text: "{text}"   table rows including the header row: {rows}')
print()
print('## This repository at the commit above: the operation registered for each watch method')
for folder in ('watch_events', 'watch_calendar_entries', 'watch_acl_rules', 'watch_settings', 'stop_channel'):
    src = open(f'{repo}/src/calendar/methods/{folder}/index.ts').read()
    print(f'    {folder}: source {re.search(r"source:\s*\n?\s*.(https://[^\x27\"]+)", src).group(1)}')
