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

## Restoring deleted tasks

REST v1 has no restore method, and the `tasks.patch` page does not say that
clearing `deleted` restores a task. It does. The sequence below was observed
live on 2026-12-19 on a consumer account, against unassigned tasks in task
lists made for the check and removed afterward
([#372](https://github.com/simiancraft/google-mcp-suite/issues/372)).

| Call | Observed |
| --- | --- |
| `tasks.delete` | 204 with an empty body. |
| `tasks.get` with the same ID | 200 with `deleted: true` and the title, notes, due date, and status intact. `tasks.list` leaves the task out unless `showDeleted` is true. |
| `tasks.patch` with `{ "deleted": false }` | 200. |
| `tasks.get` with the same ID | 200 with no `deleted` flag and the same ID, self link, title, notes, due date, status, and completion time. `tasks.list` returns the task by default again. |

`undelete_task` can therefore restore the task itself; it never creates a
replacement. The same pass showed what the operation has to account for:

- **The patch response is not the restored task.** In all six restores
  whose response was recorded it reported position `00000000002147483647`,
  and for both subtasks among them it left `parent` out, while the
  `tasks.get` that followed returned the real position and parent. The
  result comes from the read, not from the patch.
- **Position is not kept.** A restored task becomes the first among its
  siblings: the third of three top-level tasks came back first, and the
  second of two subtasks came back first under its parent.
- **Deleting a parent deletes its subtasks; restoring it does not restore
  them.** Each subtask is restored on its own. A deleted subtask reads
  without `parent`. Restored after its parent, it returns under that parent.
  Restored while its parent is still deleted, it returns as a top-level
  task, and restoring the parent afterward does not nest it again.
- **A repeat still writes.** Patching `deleted: false` on a task that is not
  deleted leaves its fields alone but returns a new `updated` time and etag.
- **`deleted: true` deletes.** That patch returned 200 and removed the task
  from the default listing, as `tasks.delete` does, so a patch operation
  that passes `deleted` through is a second way to delete.

Not observed here: assigned tasks, tasks of a deleted task list, and
occurrences of a deleted recurring series. The
[undelete_task page](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/undelete_task)
says none of them can be restored, and the
[Task resource](https://developers.google.com/workspace/tasks/reference/rest/v1/tasks)
documents `deleted` as read-only for assigned tasks. How long a deleted task
stays restorable was not measured.
