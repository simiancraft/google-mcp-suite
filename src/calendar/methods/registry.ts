import type { calendar_v3 } from '@googleapis/calendar';
import type { AnyOperation } from '../../lib/operation.js';
import { add_acl_rule } from './add_acl_rule/index.js';
import { add_calendar_entry } from './add_calendar_entry/index.js';
import { clear_calendar } from './clear_calendar/index.js';
import { create_calendar } from './create_calendar/index.js';
import { delete_acl_rule } from './delete_acl_rule/index.js';
import { delete_calendar } from './delete_calendar/index.js';
import { get_acl_rule } from './get_acl_rule/index.js';
import { get_calendar } from './get_calendar/index.js';
import { get_calendar_entry } from './get_calendar_entry/index.js';
import { get_colors } from './get_colors/index.js';
import { get_setting } from './get_setting/index.js';
import { import_event } from './import_event/index.js';
import { list_acl_rules } from './list_acl_rules/index.js';
import { list_calendar_entries } from './list_calendar_entries/index.js';
import { list_event_changes } from './list_event_changes/index.js';
import { list_event_instances } from './list_event_instances/index.js';
import { list_settings } from './list_settings/index.js';
import { move_event } from './move_event/index.js';
import { patch_acl_rule } from './patch_acl_rule/index.js';
import { patch_event } from './patch_event/index.js';
import { query_free_busy } from './query_free_busy/index.js';
import { quick_add_event } from './quick_add_event/index.js';
import { remove_calendar_entry } from './remove_calendar_entry/index.js';
import { stop_channel } from './stop_channel/index.js';
import { update_acl_rule } from './update_acl_rule/index.js';
import { update_calendar } from './update_calendar/index.js';
import { update_calendar_entry } from './update_calendar_entry/index.js';
import { watch_acl_rules } from './watch_acl_rules/index.js';
import { watch_calendar_entries } from './watch_calendar_entries/index.js';
import { watch_events } from './watch_events/index.js';
import { watch_settings } from './watch_settings/index.js';

/**
 * REST-sourced operations (beyond the MCP toolset), sourced from
 * `developers.google.com/workspace/calendar/api/v3/reference`. Same wire
 * surface as tools; merged into the registry by the server. Removals (the
 * deletes, clear_calendar, and stop_channel; reversible ones included) carry
 * `destructiveHint`; see EXTENDING.md's annotation rubric.
 *
 * The access-control writes carry it too, though they are not removals: a
 * sharing grant is a standing side effect (the `create_filter` and
 * `sheets/add_protected_range` precedents) and can escalate a scope to
 * `owner`. Those three that take `sendNotifications` are open-world: Google
 * defaults it to true, so they can send sharing notifications, potentially
 * outside the organization.
 *
 * The watches (watch_events, watch_calendar_entries, watch_acl_rules, and
 * watch_settings) are the other standing side effects and the other
 * open-world operations: a channel keeps POSTing to an HTTPS address the
 * caller names until it expires or stop_channel ends it.
 */
export const methods = {
  // events
  list_event_changes,
  list_event_instances,
  move_event,
  quick_add_event,
  import_event,
  patch_event,
  watch_events,
  // calendars
  get_calendar,
  create_calendar,
  update_calendar,
  delete_calendar,
  clear_calendar,
  // calendar list entries
  list_calendar_entries,
  get_calendar_entry,
  add_calendar_entry,
  update_calendar_entry,
  remove_calendar_entry,
  watch_calendar_entries,
  // access control
  list_acl_rules,
  get_acl_rule,
  add_acl_rule,
  update_acl_rule,
  patch_acl_rule,
  delete_acl_rule,
  watch_acl_rules,
  // availability
  query_free_busy,
  // account
  get_colors,
  list_settings,
  get_setting,
  watch_settings,
  // notification channels
  stop_channel,
} satisfies Record<string, AnyOperation<calendar_v3.Calendar>>;
