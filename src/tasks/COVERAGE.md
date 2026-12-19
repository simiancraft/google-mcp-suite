# Google Tasks coverage

## Reading tasks through REST

Google's hosted [`list_tasks`](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/list_tasks)
and [`get_task`](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/get_task)
run on backends REST v1 does not expose. This server keeps their names and
parameters and rebuilds them from [`tasks.list`](https://developers.google.com/workspace/tasks/reference/rest/v1/tasks/list)
and [`tasks.get`](https://developers.google.com/workspace/tasks/reference/rest/v1/tasks/get),
which differ by necessity:

- **IDs are REST IDs.** Task and task list IDs from the hosted server do not
  work here, and these do not work there. `~default` resolves to the default
  list, and every task reports the actual ID of its list.
- **`get_task` searches.** REST addresses a task by list and ID, so the tool
  reads every page of every list, with completed, hidden, assigned, and
  deleted tasks included, and caches nothing: a moved task is found where it
  is now. It fails when a read fails, when the ID is not found, and when the
  ID matches more than one record.
- **`list_tasks` composes.** `tasks.list` reads one list, so the tool walks
  lists in ID order. Date bounds go to REST as a wider candidate window, and
  the inclusive day window is applied here: date-only for `SCHEDULED_TIME`,
  and on the local day in `timeFilter.timeZone` (UTC by default) for
  `COMPLETED_TIME`. A task without the windowed date never matches.
- **`nextPageToken` is this server's.** It is bound to the filter and
  `pageSize` it was issued for and to a task list of the issuing account. A
  changed request, another account's token, a list deleted since, or tasks
  that changed before the resume point are refused; start over without
  `pageToken`. A page can be empty when the remaining lists hold no match.
- **`filter.starred` is refused.** REST has no star, as a filter or a field.
- **The Task is smaller.** `attachments`, `scheduledTime`, `timeZone`,
  `recurrenceRule`, and `starred` are never returned. `position` is REST's
  opaque string, which sorts lexicographically and is not an integer.
  `parentTaskId` and `position` are returned by both tools whenever REST
  supplies them.

Hosted ID interoperability, stars, attachments, exact scheduling, and
recurrence are tracked in [#371](https://github.com/simiancraft/google-mcp-suite/issues/371).

## Full replacements intentionally excluded

| Excluded PUT | Planned PATCH alternative |
| --- | --- |
| `tasklists.update` | `update_task_list` uses `tasklists.patch` to change only the title. |
| `tasks.update` | `update_task` uses `tasks.patch` to change only the supplied fields. |

The suite projects task lists and tasks into smaller objects. Sending either
projection back as a full replacement could erase fields the caller never
saw. PATCH lets callers leave those fields untouched.

Under [the PUT and PATCH convention](../../EXTENDING.md), keep both PUTs
excluded until the operation definitions explain why replacement is safe
and round-trip tests show that fields omitted from each projection survive
an update on both resources. See [#373](https://github.com/simiancraft/google-mcp-suite/issues/373).
