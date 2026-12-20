import { describe } from 'bun:test';
import { pinOperationSurface } from '../lib/testing/surface-pins.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';
import { tools } from './tools/registry.js';

describe('calendar operations', () => {
  pinOperationSurface({
    moduleUrl: import.meta.url,
    capabilitiesTitle: 'Calendar capabilities',
    instructions,
    groups: [
      { kind: 'MCP Tool', operations: tools },
      { kind: 'REST Method', operations: methods },
    ],
    toolSourcePrefix:
      'https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/',
    methodSourcePrefix: 'https://developers.google.com/workspace/calendar/api/v3/reference/',
    counts: { tools: 8, methods: 31 },
    readOnly: [
      'get_acl_rule',
      'get_calendar',
      'get_calendar_entry',
      'get_colors',
      'get_event',
      'get_setting',
      'list_acl_rules',
      'list_calendar_entries',
      'list_calendars',
      'list_event_changes',
      'list_event_instances',
      'list_events',
      'list_settings',
      'query_free_busy',
      'suggest_time',
    ],
    destructive: [
      'add_acl_rule',
      'clear_calendar',
      'delete_acl_rule',
      'delete_calendar',
      'delete_event',
      'patch_acl_rule',
      'remove_calendar_entry',
      'stop_channel',
      'update_acl_rule',
      'watch_acl_rules',
      'watch_calendar_entries',
      'watch_events',
      'watch_settings',
    ],
    openWorld: [
      'add_acl_rule',
      'patch_acl_rule',
      'update_acl_rule',
      'watch_acl_rules',
      'watch_calendar_entries',
      'watch_events',
      'watch_settings',
    ],
    nonIdempotent: [
      'add_acl_rule',
      'create_calendar',
      'create_event',
      'import_event',
      'patch_acl_rule',
      'quick_add_event',
      'update_acl_rule',
      'watch_acl_rules',
      'watch_calendar_entries',
      'watch_events',
      'watch_settings',
    ],
    openInputs: {
      'patch_event.properties.extendedProperties.properties.private':
        'A dynamic string map for private event metadata: a REST map with string values enforced, not a forwarded Struct.',
      'patch_event.properties.extendedProperties.properties.shared':
        'A dynamic string map for shared event metadata: a REST map with string values enforced, not a forwarded Struct.',
    },
  });
});
