#!/usr/bin/env python3
"""Mutation check for the Chat notification-settings change.

Applies one small defect at a time to a throwaway checkout of the head, runs
`bun test src/chat`, and records whether the suite notices. A mutant that the
suite still passes ("survived") marks behaviour no test pins.

usage: mutants.py <path to a throwaway checkout with node_modules>
"""
import json, subprocess, sys, re, os

root = sys.argv[1]
N = 'src/chat/lib/notification.ts'
G = 'src/chat/tools/get_notification_settings/'
U = 'src/chat/tools/update_notification_settings/'
MUTANTS = [
  ('get falls back to the conversation when threadId is given', G + 'handler.ts',
   "  refuseThreadMode({ threadId });\n", ""),
  ('update drops the mixed-modes refusal', U + 'handler.ts',
   "  if (inThreadMode && (notificationSetting !== undefined || muteSetting !== undefined)) {",
   "  if (false) {"),
  ('update drops the thread-mode refusal', U + 'handler.ts',
   "  refuseThreadMode({ threadId, followState });\n", ""),
  ('thread refusal ignores followState', N,
   "if (thread.threadId === undefined && thread.followState === undefined) return;",
   "if (thread.threadId === undefined) return;"),
  ('mask path for mute is the camelCase field name', N, "'mute_setting'", "'muteSetting'"),
  ('mask path for frequency is the camelCase field name', N, "'notification_setting'", "'notificationSetting'"),
  ('mask paths joined with a space after the comma', N, "paths.join(',')", "paths.join(', ')"),
  ('patch body defaults the omitted mute setting', N,
   "requestBody: forGoogle({ notificationSetting, muteSetting }),",
   "requestBody: forGoogle({ notificationSetting, muteSetting: muteSetting ?? 'UNMUTED' }),"),
  ('patch body defaults the omitted frequency', N,
   "requestBody: forGoogle({ notificationSetting, muteSetting }),",
   "requestBody: forGoogle({ notificationSetting: notificationSetting ?? 'ALL', muteSetting }),"),
  ('empty update is sent instead of refused', N,
   "  if (paths.length === 0) {\n    throw new Error('Provide at least one of notificationSetting or muteSetting.');\n  }\n", ""),
  ('resource name targets another user alias', N, "`users/me/${spaceName(conversationId)}/spaceNotificationSetting`",
   "`users/-/${spaceName(conversationId)}/spaceNotificationSetting`"),
  ('resource name skips conversationId validation', N, "${spaceName(conversationId)}", "${conversationId}"),
  ('projection passes the raw frequency through (unspecified and unknown leak)', N,
   "    notificationSetting: narrow(\n      setting.notificationSetting,\n      SpaceNotificationSetting.shape.notificationSetting.unwrap().options,\n    ),",
   "    notificationSetting: setting.notificationSetting as never,"),
  ('projection passes the raw mute state through (unspecified and unknown leak)', N,
   "    muteSetting: narrow(\n      setting.muteSetting,\n      SpaceNotificationSetting.shape.muteSetting.unwrap().options,\n    ),",
   "    muteSetting: setting.muteSetting as never,"),
  ('projection copies thread fields from the response', N,
   "  return {\n    notificationSetting: narrow(",
   "  return {\n    ...(setting as object),\n    notificationSetting: narrow("),
  ('get is not marked read-only', G + 'index.ts', "readOnlyHint: true,", "readOnlyHint: false,"),
  ('get is marked open-world', G + 'index.ts', "openWorldHint: false,", "openWorldHint: true,"),
  ('update is marked destructive', U + 'index.ts', "destructiveHint: false,", "destructiveHint: true,"),
  ('update is marked non-idempotent', U + 'index.ts', "idempotentHint: true,", "idempotentHint: false,"),
  ('update is marked read-only', U + 'index.ts', "readOnlyHint: false,", "readOnlyHint: true,"),
  ('update input exposes the unspecified frequency', 'src/chat/entities/SpaceNotificationSetting.ts',
   "z.enum(['ALL', 'MAIN_CONVERSATIONS', 'FOR_YOU', 'OFF'])",
   "z.enum(['NOTIFICATION_SETTING_UNSPECIFIED', 'ALL', 'MAIN_CONVERSATIONS', 'FOR_YOU', 'OFF'])"),
  ('get input is not strict (unknown keys accepted)', G + 'schema.ts', "z.strictObject", "z.object"),
  ('update input is not strict (unknown keys accepted)', U + 'schema.ts', "z.strictObject", "z.object"),
  ('get tool left out of the registry', 'src/chat/tools/registry.ts', "  get_notification_settings,\n", ""),
]

def run():
    p = subprocess.run(['bun', 'test', 'src/chat'], cwd=root, capture_output=True, text=True,
                       env={**os.environ, 'NO_COLOR': '1'})
    out = p.stdout + p.stderr
    m = re.search(r'(\d+) pass\s+(\d+) fail', out)
    failed = sorted(set(re.findall(r'^\(fail\) (.+?)(?: \[[\d.]+ms\])?$', out, re.M)))
    return p.returncode, (int(m.group(1)), int(m.group(2))) if m else None, failed

results = []
code, counts, _ = run()
results.append({'mutant': '(none: the head as pushed)', 'exit': code, 'pass_fail': counts, 'verdict': 'baseline'})
assert code == 0, 'baseline must pass'
for label, path, old, new in MUTANTS:
    full = os.path.join(root, path)
    src = open(full).read()
    assert src.count(old) >= 1, f'mutation target missing: {label}'
    open(full, 'w').write(src.replace(old, new, 1))
    try:
        code, counts, failed = run()
    finally:
        open(full, 'w').write(src)
    results.append({'mutant': label, 'file': path, 'exit': code, 'pass_fail': counts,
                    'verdict': 'killed' if code != 0 else 'SURVIVED', 'failing_tests': failed})
code, counts, _ = run()
assert code == 0, 'tree must be restored'
killed = sum(r['verdict'] == 'killed' for r in results)
print(json.dumps({'command': 'bun test src/chat', 'mutants': len(MUTANTS), 'killed': killed,
                  'survived': len(MUTANTS) - killed, 'results': results}, indent=2))
