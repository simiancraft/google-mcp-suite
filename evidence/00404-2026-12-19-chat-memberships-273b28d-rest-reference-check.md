# REST reference sentences the membership mapping relies on

Pages fetched 2026-12-19. Each sentence was searched for verbatim in the page text.

| Page | Relied on for | Sentence | Found |
| --- | --- | --- | --- |
| [spaces.members/list](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/list) | apps phase filter is a documented filter | To filter by type, set member.type to HUMAN or BOT. | yes |
| [spaces.members/list](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/list) | a filter would drop Google Groups, so the people phase lists unfiltered | If a filter is set, Google Group memberships that don't match the filter criteria aren't returned. | yes |
| [spaces.members/list](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/list) | JOINED_AND_INVITED maps to showInvited | When true, also returns memberships associated with invited members, in addition to other types of memberships. | yes |
| [spaces.members/list](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/list) | non-positive page sizes are replaced locally, not sent | Negative values return an INVALID_ARGUMENT error. | yes |
| [spaces.members/list](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/list) | user authentication lists what the user can access | Listing memberships with User authentication lists memberships in spaces that the authenticated user has access to. | yes |
| [User](https://developers.google.com/workspace/chat/api/reference/rest/v1/User) | add_membership names the person users/{email} | the user's email address can be used as an alias for {user} in API requests. | yes |
| [spaces.members/create](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/create) | an add can come back INVITED | if the specified member has their auto-accept policy turned off, then they're invited, and must accept the space invitation before joining. | yes |
| [spaces.members/get](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/get) | update_membership looks the member up by email | You can use the user's email as an alias for {member}. | yes |
| [spaces.members/patch](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/patch) | the patch is addressed by the server-assigned name | Identifier. Resource name of the membership, assigned by the server. | yes |
| [spaces.members/patch](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/patch) | role is the only supported update field | Currently supported field paths: role | yes |
| [spaces.members](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members) | REST spells the hosted ASSISTANT_MANAGER role with a ROLE_ prefix | ROLE_ASSISTANT_MANAGER | yes |
| [spaces.members](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members) | NOT_A_MEMBER is a REST state with no hosted equivalent | NOT_A_MEMBER | yes |
| [spaces.members/delete](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/delete) | remove_membership accepts an email | You can use the email as an alias for {member}. | yes |
| [spaces.members/delete](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/delete) | the only documented name forms; no alias for the caller (users/me) | Format: spaces/{space}/members/{member} or spaces/{space}/members/app. | yes |
| [spaces.members/delete](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.members/delete) | app removal is documented for the calling app only | When deleting an app membership, requires the chat.memberships.app scope and spaces/{space}/members/app format. | yes |

Occurrences of `members/me` or `users/me` in the five method pages and the resource page: 0.

Missing sentences or unexpected aliases: 0.
