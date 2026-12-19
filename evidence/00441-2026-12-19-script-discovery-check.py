#!/usr/bin/env python3
"""What the Chat v1 discovery document and the installed @googleapis/chat offer for
per-user notification settings and thread follow state.

usage: discovery-check.py <repository root with node_modules>
"""
import json, re, sys, urllib.request, datetime

root = sys.argv[1]
d = json.load(urllib.request.urlopen('https://chat.googleapis.com/$discovery/rest?version=v1'))
sns = d['resources']['users']['resources']['spaces']['resources']['spaceNotificationSetting']['methods']

def ids(node):
    for m in node.get('methods', {}).values():
        yield m['id']
    for r in node.get('resources', {}).values():
        yield from ids(r)

def props(schemas):
    for name, s in schemas.items():
        for p in s.get('properties', {}):
            yield f'{name}.{p}'

all_ids = sorted(ids(d))
all_props = sorted(props(d['schemas']))
dts = open(f'{root}/node_modules/@googleapis/chat/build/v1.d.ts').read()
pkg = json.load(open(f'{root}/node_modules/@googleapis/chat/package.json'))
report = {
    'fetched': datetime.date.today().isoformat(),
    'discovery': {
        'url': 'https://chat.googleapis.com/$discovery/rest?version=v1',
        'revision': d['revision'],
        'method_count': len(all_ids),
        'spaceNotificationSetting': {
            name: {
                'id': m['id'], 'http': m['httpMethod'], 'path': m['path'], 'scopes': m['scopes'],
                'name_pattern': m['parameters']['name']['pattern'],
                'name_description': m['parameters']['name']['description'],
                **({'updateMask_description': m['parameters']['updateMask']['description']} if 'updateMask' in m['parameters'] else {}),
            } for name, m in sns.items()
        },
        'SpaceNotificationSetting_properties': list(d['schemas']['SpaceNotificationSetting']['properties']),
        'notificationSetting_enum': dict(zip(
            d['schemas']['SpaceNotificationSetting']['properties']['notificationSetting']['enum'],
            d['schemas']['SpaceNotificationSetting']['properties']['notificationSetting']['enumDescriptions'])),
        'muteSetting_enum': dict(zip(
            d['schemas']['SpaceNotificationSetting']['properties']['muteSetting']['enum'],
            d['schemas']['SpaceNotificationSetting']['properties']['muteSetting']['enumDescriptions'])),
        'method_ids_mentioning_follow': [i for i in all_ids if 'follow' in i.lower()],
        'schema_properties_mentioning_follow': [p for p in all_props if 'follow' in p.lower()],
        'users.spaces.threads_methods': sorted(d['resources']['users']['resources']['spaces']['resources']['threads']['methods']),
        'spaces.threads_methods_and_scopes': {
            n: m['scopes'] for n, m in d['resources']['spaces']['resources']['threads']['methods'].items()},
        'Thread_properties': sorted(d['schemas']['Thread']['properties']),
    },
    'installed_client': {
        'package': f"@googleapis/chat {pkg['version']}",
        'has_Resource$Users$Spaces$Spacenotificationsetting': 'class Resource$Users$Spaces$Spacenotificationsetting' in dts,
        'patch_params_fields': re.findall(r'^\s+(\w+)\?:', re.search(
            r'interface Params\$Resource\$Users\$Spaces\$Spacenotificationsetting\$Patch[^{]*\{(.*?)\n    \}', dts, re.S).group(1), re.M),
        'identifiers_containing_followState': sorted(set(re.findall(r'\w*[Ff]ollowState\w*', dts))),
    },
}
print(json.dumps(report, indent=2))
