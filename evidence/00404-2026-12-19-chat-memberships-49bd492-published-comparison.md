# Published tool pages against the served `tools/list`

Served surface captured at `49bd492df8fb6d87e3ad8ccb8c982214133b8362`. Pages fetched 2026-12-19 from
`https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/<tool>`.

## list_memberships

Page last updated 2026-11-27 UTC.

| Aspect | Published | Served | Verdict |
| --- | --- | --- | --- |
| wire name | `list_memberships` | `list_memberships` | match |
| input fields | `conversationId, pageSize, pageToken, membershipFilter, includeGroups` | `conversationId, pageSize, pageToken, membershipFilter, includeGroups` | match |
| required inputs | `conversationId` | `conversationId` | match |
| output fields (top level) | `memberships, nextPageToken, groupMemberships` | `memberships, nextPageToken, groupMemberships` | match |
| readOnlyHint | `true` | `true` | match |
| destructiveHint | `false` | `false` | match |
| idempotentHint | `true` | `true` | match |
| openWorldHint | `false` | `false` | match |
| source citation | `.../tools_list/list_memberships` | `.../tools_list/list_memberships` | match |

## add_membership

Page last updated 2026-12-17 UTC.

| Aspect | Published | Served | Verdict |
| --- | --- | --- | --- |
| wire name | `add_membership` | `add_membership` | match |
| input fields | `conversationId, memberEmail, groupEmail` | `conversationId, memberEmail, groupEmail` | match |
| required inputs | `conversationId` | `conversationId` | match |
| output fields (top level) | `member, state, role, groupId` | `member, state, role, groupId` | match |
| readOnlyHint | `false` | `false` | match |
| destructiveHint | `false` | `false` | match |
| idempotentHint | `true` | `true` | match |
| openWorldHint | `false` | `false` | match |
| source citation | `.../tools_list/add_membership` | `.../tools_list/add_membership` | match |

## update_membership

Page last updated 2026-12-17 UTC.

| Aspect | Published | Served | Verdict |
| --- | --- | --- | --- |
| wire name | `update_membership` | `update_membership` | match |
| input fields | `conversationId, memberEmail, role` | `conversationId, memberEmail, role` | match |
| required inputs | `conversationId, memberEmail, role` | `conversationId, memberEmail, role` | match |
| output fields (top level) | `member, state, role, groupId` | `member, state, role, groupId` | match |
| readOnlyHint | `false` | `false` | match |
| destructiveHint | `false` | `false` | match |
| idempotentHint | `true` | `true` | match |
| openWorldHint | `false` | `false` | match |
| source citation | `.../tools_list/update_membership` | `.../tools_list/update_membership` | match |

## remove_membership

Page last updated 2026-12-17 UTC.

| Aspect | Published | Served | Verdict |
| --- | --- | --- | --- |
| wire name | `remove_membership` | `remove_membership` | match |
| input fields | `conversationId, memberEmail, memberId` | `conversationId, memberEmail, memberId` | match |
| required inputs | `conversationId` | `conversationId` | match |
| output fields (top level) | `(none)` | `(none)` | match |
| readOnlyHint | `false` | `false` | match |
| destructiveHint | `true` | `true` | match |
| idempotentHint | `true` | `true` | match |
| openWorldHint | `false` | `false` | match |
| source citation | `.../tools_list/remove_membership` | `.../tools_list/remove_membership` | match |

## Nested shapes

| Shape | Published | Served | Verdict |
| --- | --- | --- | --- |
| Membership fields | `member, state, role, groupId` | `member, state, role, groupId` | match |
| User fields | `userId, displayName, email, userType` | `userId, displayName, email, userType` | match |
| GroupMembership fields | `groupId, state` | `groupId, state` | match |

## Enums

The served enums leave out each `*_UNSPECIFIED` member on purpose (EXTENDING.md, Enum policy).

| Enum | Published | Served | Published minus served | Verdict |
| --- | --- | --- | --- | --- |
| MembershipFilter (input) | `MEMBERSHIP_FILTER_UNSPECIFIED, JOINED_ONLY, JOINED_AND_INVITED` | `JOINED_ONLY, JOINED_AND_INVITED` | `MEMBERSHIP_FILTER_UNSPECIFIED` | only the unspecified member differs |
| Role (input and output) | `ROLE_UNSPECIFIED, MEMBER, MANAGER, ASSISTANT_MANAGER` | `MEMBER, MANAGER, ASSISTANT_MANAGER` | `ROLE_UNSPECIFIED` | only the unspecified member differs |
| State (output) | `STATE_UNSPECIFIED, JOINED, INVITED` | `JOINED, INVITED` | `STATE_UNSPECIFIED` | only the unspecified member differs |
| UserType (output) | `USER_TYPE_UNSPECIFIED, HUMAN, APP` | `HUMAN, APP` | `USER_TYPE_UNSPECIFIED` | only the unspecified member differs |

Mismatches: 0.

