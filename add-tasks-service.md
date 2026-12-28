# Google Tasks service plan (#150)

## Goal

Serve 17 operations per account through
`google-mcp-tasks`, suite dispatch, and HTTP. Account for all 12 hosted
tools and 14 REST methods. Require green `bun run check`, a passing doctor
probe per account, generated capabilities, usage and coverage docs, and a
completed live matrix. Track limitations in #371, #372, and #373.

## Domain context

Sources from the [2026-12-18 survey](https://github.com/simiancraft/google-mcp-suite/issues/159)
include the [hosted toolset](https://developers.google.com/workspace/tasks/reference/mcp),
[REST reference](https://developers.google.com/workspace/tasks/reference/rest),
[Task schema](https://developers.google.com/workspace/tasks/reference/rest/v1/tasks),
and [v1 discovery](https://www.googleapis.com/discovery/v1/apis/tasks/v1/rest)
revision 20261215. Re-fetch and cite each operation page at implementation.

1. Bind the v1 REST client through shared OAuth. Add
   `https://www.googleapis.com/auth/tasks` to SCOPES and doctor together.
   Enable `tasks.googleapis.com`, update consent, and obtain fresh consent
   for every account before live use. No account argument or hosted proxy.
2. Use REST IDs everywhere. Hosted Task and TaskList IDs are incompatible,
   including parent, predecessor, and destination references. Resolve
   `~default` to REST `@default` and return the actual list ID. As in Drive,
   disclose differences in descriptions and COVERAGE.
3. For taskId alone, enumerate all list and task pages with showAssigned,
   showDeleted, showCompleted, and showHidden. Require one match, including
   after moves. Reject missing, ambiguous, or incomplete results before
   writing. Keep I/O in handlers and pure selection, filtering, paging,
   ordering, and projection in lib/ with exhaustive fixture tests.
4. Page one list or all lists in stable traversal order. Bind opaque
   continuations to account, normalized filter, size, list cursor, task
   cursor, and residual rows. Reject mismatches and partial upstream reads.
   Default to UNCOMPLETED except COMPLETED_TIME defaults to COMPLETED and
   rejects UNCOMPLETED. Support ALL, exclude deleted by default, and apply
   inclusive local day bounds to due dates or zoned completion timestamps.
   Reject starred filters even when false.
5. Project updated to lastModified, notes to description, status to completed,
   parent to parentTaskId, due to scheduledDate (date only), and deadline.date
   to deadlineDate when supported. REST completed is a timestamp. Keep
   position an opaque lexicographic string. Omit unavailable assignment
   details, stars, attachments, times, zones, and recurrence. Links cannot
   reconstruct attachments. Reject unsupported edits before writes,
   including notes on Docs assignments, series options, and empty patches.
6. Validate open predecessors among eligible destination siblings, excluding
   self and hidden tasks. Omission means first. Preserve parent within a
   list, promote across lists, and reject deleted moves and completed moves
   except cross-list without predecessor. Never promise series movement.
   Protect assigned tasks from deletion because removal can propagate to
   Docs or Chat. Never recreate a task to simulate recovery.

## Operation list

Keep MCP names and parameters (`taskListId`, `taskId`, `pageSize`,
`precedingTaskId`) and transcribe page hints verbatim. Bits mean read-only,
destructive, idempotent, and open-world in order, with 1 for true.

### tools/

| Page and wire name | Hints | REST mapping and limits |
|---|---|---|
| [list_task_lists](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/list_task_lists) | 1010 | tasklists.list, positive size default 100, accumulate to size and derive hasMoreItems from overflow or continuation |
| [create_task_list](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/create_task_list) | 0000 | tasklists.insert title, return list |
| [update_task_list](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/update_task_list) | 0010 | tasklists.patch title by resolved list ID |
| [list_tasks](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/list_tasks) | 1010 | tasks.list composition, pageSize 1 to 100 (default 100), tasks and nextPageToken |
| [get_task](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/get_task) | 1010 | Resolve list then tasks.get, include completed and deleted records |
| [create_task](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/create_task) | 0000 | tasks.insert with previous, default list and top placement, require supported content |
| [update_task](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/update_task) | 0010 | tasks.patch only supplied fields, distinguish clearing from omission |
| [complete_task](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/complete_task) | 0010 | tasks.patch status completed, return unchanged if already complete |
| [uncomplete_task](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/uncomplete_task) | 0010 | tasks.patch status needsAction, handle repeated calls |
| [move_task](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/move_task) | 0010 | tasks.move with source, destinationTasklist, parent, and previous |
| [delete_task](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/delete_task) | 0110 | tasks.delete returns empty, return verified tombstone and handle already deleted records |
| [undelete_task](https://developers.google.com/workspace/tasks/reference/mcp/tools_list/undelete_task) | 0010 | tasks.patch deleted=false (proven live, #372), return the same-ID readback, never the patch response, and skip the patch when not deleted |

### methods/

Use REST vocabulary (`tasklist`, `task`, `parent`, and `previous`) and
EXTENDING.md hints for the five additional methods. Distinguish task lists
from tasks and name the subtask creation separately.

| REST v1 method | Additional wire name and hints or disposition |
|---|---|
| tasklists.list | list_task_lists |
| tasklists.get | get_task_list 1010 |
| tasklists.insert | create_task_list |
| tasklists.patch | update_task_list |
| tasklists.update | Skip PUT (#373) |
| tasklists.delete | delete_task_list 0110 |
| tasks.list | list_tasks |
| tasks.get | get_task |
| tasks.insert | create_task plus create_subtask 0000 for parent placement |
| tasks.patch | update_task and status tools plus patch_task 0010 for sparse REST fields such as completion timestamp, guard deleted per #372 |
| tasks.update | Skip PUT (#373) |
| tasks.move | move_task |
| tasks.delete | delete_task |
| tasks.clear | clear_completed_tasks 0110 hides completed tasks in one list |

## Deferrals as issues

Carry these into COVERAGE with reasons and links, following Calendar.

- [#371](https://github.com/simiancraft/google-mcp-suite/issues/371) tracks
  hosted ID interoperability, starred filters, attachments, exact scheduling,
  and recurrence and series behavior unavailable through REST.
- [#372](https://github.com/simiancraft/google-mcp-suite/issues/372) is
  proven: delete, deleted read, patch, active read by original ID, and
  cleanup ran live on disposable unassigned tasks on 2026-12-19. COVERAGE
  records the sequence and its limits (position, subtasks, repeats, and
  `deleted: true`), so #351 implements undelete_task.
- [#373](https://github.com/simiancraft/google-mcp-suite/issues/373) tracks
  both full replacements. PATCH avoids erasing unprojected fields.

## File trees and commit sequence

Before and after (relevant paths only)

```text
before
  src/{auth/config,doctor/services,host/services,suite/dispatch}.ts
  package.json, bun.lock, PROVISIONING.md
after
  same paths updated, plus
  src/tasks/
    index.ts, service.ts, service.test.ts, capabilities.ts, operation.ts
    instructions.ts, instructions.test.ts, operations.test.ts
    entities/{TaskList,Task,...}.ts
    lib/ (projections, lookup, paging, ordering, and tests)
    {tools,methods}/registry.ts
    {tools,methods}/<name>/{index,handler,schema,handler.test}.ts
    README.md, COVERAGE.md, CAPABILITIES.md
  .github/assets/ (Tasks icon)
```

Every commit requires green `bun run check` at 100% coverage. Each registry
change also regenerates capabilities and pins counts and all four hint
sets. Each operation needs strict schemas, source metadata, exact stub
requests, output parsing, and failure tests.

1. #347 plan alone, review against #159.
2. #347 typed dependency, empty bootstrap, scope, planned doctor entry,
   and provisioning. Test isolation and empty built tools/list.
3. #348 list_task_lists with binder and surface tests, then a separate
   create and rename commit. Check truncation and defaults.
4. #349 task reads. Check ambiguous IDs, partial scans, time boundaries,
   and continuation isolation without skips or duplicates.
5. #350 content writes, then completion transitions separately. Test
   refusals with zero writes and repeated transitions.
6. #351 move, then deletion and recovery. Check siblings, protected
   targets, and the restoration limits in COVERAGE.
7. #352 one commit per REST resource. Reconcile all methods in COVERAGE.
8. #352 publish bin, dispatch, host, and doctor flip together. Mock
   tasklists.list({maxResults: 1}) success and failure, check parity,
   and run doctor live per account.
9. #353 service docs, tested instructions, icon, metadata, and suite
   counts. Check links, examples, and clean capability regeneration.
10. #354 matrix citations and live verification, separate fixes, then
    delete the plan alone. Check references and complete Phase 5 review.

## Verification checklist

- [ ] Check scope drift, fresh grants, doctor probes, and bin parity.
- [ ] Run built stdio with StdioClientTransport and GOOGLE_MCP_ACCOUNT.
      Compare inventory before and after. Pair every destructive call
      with same-pass disposable data, confirm cleanup, and log dated IDs.
- [ ] Open the operational matrix, cite it in AGENTS.md, EXTENDING.md,
      and ADDING-A-SERVICE.md, and tick unit and live boxes for every
      shipped operation with documented exceptions.
- [ ] Update service and suite docs including README and ADOPTING totals,
      provisioning, and PR template. Verify clean regeneration and review
      architecture, security, release polish, and adoption.
- [ ] Delete this plan and check for dangling references.
