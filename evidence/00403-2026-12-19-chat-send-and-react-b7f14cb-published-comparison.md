# Published MCP tool pages against the emitted tools/list definitions

fetched (UTC): 2026-12-19T08:34:19.602Z
- https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/send_message: HTTP 200, 15212 bytes, sha256 2b7103e51e7c3f42510e007c08607b1a255cf17830541c240d4a04a71d473ea7
- https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/add_reaction: HTTP 200, 2465 bytes, sha256 5f9919d3e8c48e814a47344e00da672560732cc0d35fe695f0c6427eacdfcad3

| Tool | Compared | Published | Emitted | Result |
|---|---|---|---|---|
| `send_message` | wire name | `"send_message"` | `"send_message"` | match |
| `send_message` | hints (readOnly, destructive, idempotent, openWorld) | `{"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":true}` | `{"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":true}` | match |
| `send_message` | source link equals the page | `"https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/send_message"` | `"https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/send_message"` | match |
| `send_message` | input fields | `["conversationId","threadId","messageText","cards","inlineCitations","footerCitedSources"]` | `["conversationId","threadId","messageText","cards","inlineCitations","footerCitedSources"]` | match |
| `send_message` | required inputs | `["conversationId","messageText"]` | `["conversationId","messageText"]` | match |
| `send_message` | Citation fields | `["id","citedSources"]` | `["id","citedSources"]` | match |
| `send_message` | Citation required | `["id","citedSources"]` | `["id","citedSources"]` | match |
| `send_message` | CitedSource fields (footerCitedSources) | `["title","url","snippet","imageUrl","footer"]` | `["title","url","snippet","imageUrl","footer"]` | match |
| `send_message` | CitedSource required (footerCitedSources) | `["title","url"]` | `["title","url"]` | match |
| `send_message` | CitedSource fields (Citation.citedSources) | `["title","url","snippet","imageUrl","footer"]` | `["title","url","snippet","imageUrl","footer"]` | match |
| `send_message` | CitedSource required (Citation.citedSources) | `["title","url"]` | `["title","url"]` | match |
| `send_message` | cards is an array of open objects | `"array of object"` | `"array of object"` | match |
| `send_message` | output fields | `["message"]` | `["message"]` | match |
| `send_message` | ChatMessage fields | `["messageId","threadId","plaintextBody","sender","createTime","threadedReply","attachments","reactionSummaries","quotedMessageMetadata"]` | `["messageId","threadId","plaintextBody","sender","createTime","threadedReply","attachments","reactionSummaries","quotedMessageMetadata"]` | match |
| `send_message` | User fields | `["userId","displayName","email","userType"]` | `["userId","displayName","email","userType"]` | match |
| `send_message` | ChatAttachmentMetadata fields | `["attachmentId","filename","mimeType","source","driveFileId"]` | `["attachmentId","filename","mimeType","source","driveFileId"]` | match |
| `send_message` | ReactionSummary fields | `["emoji","count"]` | `["emoji","count"]` | match |
| `send_message` | QuotedMessageMetadata fields | `["messageId","lastUpdateTime","quoteType","plaintextBody","sender","attachments","forwardedMetadata"]` | `["messageId","lastUpdateTime","quoteType","plaintextBody","sender","attachments","forwardedMetadata"]` | match |
| `send_message` | ForwardedMetadata fields | `["conversationId","conversationDisplayName"]` | `["conversationId","conversationDisplayName"]` | match |
| `send_message` | published hint line, verbatim | Destructive Hint: ❌ / Idempotent Hint: ❌ / Read Only Hint: ❌ / Open World Hint: ✅ | | |
| `add_reaction` | wire name | `"add_reaction"` | `"add_reaction"` | match |
| `add_reaction` | hints (readOnly, destructive, idempotent, openWorld) | `{"readOnlyHint":false,"destructiveHint":false,"idempotentHint":true,"openWorldHint":true}` | `{"readOnlyHint":false,"destructiveHint":false,"idempotentHint":true,"openWorldHint":true}` | match |
| `add_reaction` | source link equals the page | `"https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/add_reaction"` | `"https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/add_reaction"` | match |
| `add_reaction` | input fields | `["messageId","emoji"]` | `["messageId","emoji"]` | match |
| `add_reaction` | required inputs | `["messageId","emoji"]` | `["messageId","emoji"]` | match |
| `add_reaction` | output has fields | `false` | `false` | match |
| `add_reaction` | published hint line, verbatim | Destructive Hint: ❌ / Idempotent Hint: ✅ / Read Only Hint: ❌ / Open World Hint: ✅ | | |

Sentences on the send_message page that the local refusals transcribe, verbatim as fetched:

| Rule | Sentence found on the page |
|---|---|
| all-users prohibition | "Mentioning all users (e.g., using `@all` or an HTML tag with `users/all`) is strictly prohibited." |
| mention cap | "A maximum of 10 mentions are allowed per message." |
| inline citation cap | "A maximum of 20 inline citations are allowed per message." |
| cited source cap | "A maximum of 50 cited sources are allowed in total across all inline citations and footer sources in a message." |

comparisons: 25; sentences looked for: 4
differences or missing sentences: 0
