# Google Tasks coverage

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
