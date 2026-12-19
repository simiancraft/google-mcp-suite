# Gmail tool coverage

Tracks what this server exposes against Google's surface, so gaps are visible.
Two reference surfaces: the **MCP toolset** (Google's curated tool list) and the
**discovery document** (every REST method).

- MCP reference: `https://developers.google.com/workspace/gmail/api/reference/mcp`
- Discovery: `https://gmail.googleapis.com/$discovery/rest?version=v1`

## Tools: the MCP toolset (`tools/`, 30<!-- count:gmail.tools --> of 30)

The registry exposes all 30<!-- count:gmail.tools --> tools from the [GA tool list](https://developers.google.com/workspace/gmail/api/reference/mcp).
Each operation cites its reference page in `index.ts`.

`search_threads`, `get_thread`, `get_message`, `list_drafts`, `get_draft`, `create_draft`,
`update_draft`, `send_message`, `reply`, `forward`, `list_labels`, `create_label`, `update_label`,
`label_message`, `update_message_labels`, `label_thread`, `unlabel_message` ⚠️,
`unlabel_thread` ⚠️, `apply_sensitive_message_label` ⚠️, `apply_sensitive_thread_label` ⚠️,
`trash_message` ⚠️, `untrash_message`, `trash_thread` ⚠️, `untrash_thread`,
`mark_message_spam` ⚠️, `unmark_message_spam`, `mark_thread_spam` ⚠️, `unmark_thread_spam`,
`create_filter`, and `list_filters`.

`update_message_labels` excludes `TRASH` and `SPAM`.
The sensitive label tools apply `TRASH` via `trash` or `SPAM` via `modify` to
one message or every current message in a thread. They reject
`LABEL_OPTION_UNSPECIFIED` before calling Gmail and return `{}` on success.

Each tool transcribes the four annotations published on its MCP page.

`label_message`, `unlabel_message`, `label_thread`, and `unlabel_thread` match
the GA inputs and all four annotation hints. Their GA responses have no fields,
so the tools discard the REST `modify` response and return `{}` on success.
Label IDs pass through to Gmail for validation, including restrictions on
removing system labels such as `SPAM`.

`mark_message_spam` and `unmark_message_spam` add and remove the `SPAM` label
on one message with `messages.modify`. `mark_thread_spam` and `unmark_thread_spam`
do the same for all current messages in a thread with `threads.modify`.
All four return `{}`. Unmarking does not add `INBOX`.

### Label creation and listing

[`create_label`](https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/create_label)
and [`list_labels`](https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/list_labels)
use the published annotations. Creation sends a slash-delimited name unchanged.
REST has no `autoCreateParentLabels` switch, so we omit it to keep creation to
one write and avoid leaving partially created hierarchies. Create parents first.
A specific preset overrides deprecated raw colors. The legacy input still
requires two six-digit hex strings because REST has no color-name resolver.
Unspecified visibility uses the documented create defaults.

[`labels.list`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.labels/list)
returns a single catalog with limited fields. We omit missing counts,
visibilities, and incomplete color pairs instead of fetching each label.
Use `get_label` for details. Both hex values must match a tile to identify a
preset. Other complete pairs return `LABEL_COLOR_PRESET_UNSPECIFIED`.

### Tools that replaced REST methods

Eleven names shipped as REST methods until Google published a GA tool page
under the same name (issue #140): `get_message`, `get_draft`, `send_message`,
`update_draft`, `update_label`, `create_filter`, `list_filters`,
`trash_message`, `trash_thread`, `untrash_message`, and `untrash_thread`. Each
is now a transcription of its tool page: the page's input names and its four
annotations. The REST methods of those names are retired; none is kept beside
its tool, because a wire name resolves once.

The hints that changed with the switch: `send_message` and `create_filter` are
no longer destructive, `create_filter` is idempotent, and `update_draft` and
`update_label` are not idempotent. The server replays only idempotent
operations after a credential refresh, so it no longer replays those two
updates.

`get_message` and `get_draft` take `messageFormat` and default to `PLAIN_TEXT`:
text and attachment details without HTML, with a plain rendering derived from
the HTML when a message has no text part. `METADATA_ONLY` omits subject and
snippet, `MINIMAL` adds them, and `FULL_CONTENT` adds `htmlBody` (for
`get_message`, also `threadId`, `historyId`, `internalDate`, and
`sizeEstimate`). `RAW` is served only for a body-only message or draft and is
refused when there are attachments. Both return the sender and recipients as
address strings and the date as RFC 3339 UTC; `get_message` carries display
names in `addressDisplayNames` and returns only system and user label IDs.
`get_draft` links to the draft's compose view by message ID.

`send_message` sends a new message or, with `draftId`, an existing draft
unchanged through `drafts.send` (recipients, subject, and bodies are then
ignored, and attachments or a reply target are rejected). `replyToMessageId`
reads the original for its thread and `Message-ID`; `replyThreadId` sets the
thread without that read, and the two are exclusive. It returns the message
ID, thread ID, and Gmail link, plus `labelIds` for a sent draft, not the full
message. `send_draft` stays as the REST method for `drafts.send`.

`update_draft` reads the draft, then replaces its message. Recipients and the
subject keep their current values when omitted or empty, and both bodies are
kept when neither is supplied. Supplying one body format clears the other; no
HTML alternative is derived here. Attachments are replaced as a set, so
omitting them removes the files on the draft. It returns what `get_draft`
returns for `FULL_CONTENT`.

`update_label` still wraps `labels.patch`. `displayName` is sent as the REST
`name`, `colorPreset` overrides the deprecated hex `color`, and
`messageListVisibility` and `labelListVisibility` map to the REST visibility
values. The returned label keeps `name` for the display name.

`create_filter` takes the tool's criteria and label actions. `containWords`
and `doesNotContainWords` become the REST `query` and `negatedQuery` as a
braced list of quoted words, so `query` cannot accompany them;
`sizeComparison` is upper case and travels with `size`. The tool has no
`forward` action and no `excludeChats` or `negatedQuery` criterion, so
`create_filter` can no longer set them. `list_filters` pages over the
unpaginated `filters.list` response: `pageSize` defaults to 20 (maximum 50)
and `pageToken` is the offset of the next filter. Both project the tool
shape, which drops `forward` and `excludeChats` and folds a `negatedQuery`
that is not a word list into `query`; `get_filter` and `delete_filter` remain
REST methods, and `get_filter` returns the full REST filter.

The four trash tools take the same ID as before and return `{}`; their GA
responses have no fields, so the REST response is discarded. Read the message
or thread afterward for its labels.

## Methods: REST reference (`methods/`, 46<!-- count:gmail.methods -->)

Operations beyond the MCP toolset, sourced from the REST reference.

| Resource | Implemented |
|----------|-------------|
| users | `get_profile` |
| history | `list_history` |
| messages | `list_messages`, `insert_message`, `import_message`, `delete_message` ⚠️, `download_attachment`, `batch_modify_messages` ⚠️, `batch_delete_messages` ⚠️ |
| drafts | `delete_draft` ⚠️, `send_draft` ⚠️ |
| labels | `get_label`, `delete_label` ⚠️ |
| threads | `delete_thread` ⚠️ |
| filters | `get_filter`, `delete_filter` ⚠️ |
| sendAs | `get_send_as`, `list_send_as`, `update_send_as` |
| forwardingAddresses | `get_forwarding_address`, `list_forwarding_addresses` |
| sendAs.smimeInfo | `get_smime_info`, `list_smime_info`, `add_smime_info`, `set_default_smime_info`, `delete_smime_info` ⚠️ |
| cse.identities | `create_cse_identity`, `get_cse_identity`, `list_cse_identities`, `update_cse_identity`, `delete_cse_identity` ⚠️ |
| cse.keypairs | `create_cse_keypair`, `get_cse_keypair`, `list_cse_keypairs`, `enable_cse_keypair`, `disable_cse_keypair` ⚠️, `obliterate_cse_keypair` ⚠️ |
| settings | `get_vacation`, `update_vacation` ⚠️, `get_auto_forwarding`, `get_imap`, `update_imap` ⚠️, `get_pop`, `update_pop` ⚠️, `get_language`, `update_language` |

⚠️ = destructive (`destructiveHint`): a removal (delete, trash, unlabel), a
send, or a standing side effect like a vacation responder or an IMAP or POP
rule that deletes mail as clients act. Tools carry their page's hints instead,
which is why `send_message` and `create_filter` are unmarked.
Other settings updates and additive modifications are not destructive (see
EXTENDING.md's annotation rubric). Permanent deletes also require the
`https://mail.google.com/` scope. Sends and `update_vacation` are open-world
(`openWorldHint`): they can reach arbitrary external recipients.

All nine account-settings methods accept the existing `gmail.settings.basic`
scope, as listed in each method's Authorization scopes section (linked from
CAPABILITIES.md). No scope expansion is needed. Unspecified enum sentinels are
not exposed; unknown output enum values are dropped under the suite policy.

The four settings updates are HTTP PUTs with the corresponding settings
resource as the request body; neither the update pages nor their resource
pages say what happens to omitted fields. For `update_vacation` it was observed
live on 2026-09-19: a call sent with only `enableAutoReply` reset the stored
subject and body. For `update_imap`, `update_pop`, and `update_language` it is
unverified: their live round trips on 2026-12-17 sent every field, so they
show that a full write takes effect and restores, not what an omitted field
does. The five reads and all four updates are live-verified. All four are treated as
full replacements: read the current settings first and send every field to
keep. Each operation links its update reference in CAPABILITIES.md; those
pages link the corresponding resource definitions.

The five identity and access methods (issue #6) accept the existing
`gmail.settings.basic` scope; no scopes were added. Send-as reads include the
primary address and custom aliases. User-OAuth updates support only the primary
address: `displayName`, `replyToAddress`, HTML `signature`, and `isDefault` (only
`true` is writable). `sendAsEmail`, `isPrimary`, and `verificationStatus` are
read-only on updates; `smtpMsa` and `treatAsAlias` apply only to custom aliases
and are excluded from inputs. The output SMTP projection omits both write-only
credentials, `username` and `password`. Unknown output enums are dropped, and
unspecified enum sentinels are not exposed.

`update_send_as` wraps the
[patch reference](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs/patch),
which leaves omitted fields unchanged. The
[update reference](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs/update)
(PUT, intentionally not exposed; see below) limits non-primary updates to
delegated service accounts, and the patch page does not repeat that
restriction; the suite applies the same primary-only input policy to the patch.
Administrator policy can silently prevent primary display-name changes.
Gmail applies signatures automatically in the web UI. For `create_draft`,
`send_message`, `reply`, and `forward`, set `includeSignature: true` to append
the configured web signature.

Forwarding reads expose destinations and verification without enabling mail
forwarding or sending email. All five methods have stub-client tests and were
run live on 2026-09-19 against a primary address, `update_send_as` with
unchanged values.
No custom alias was available, so the refusal of a non-primary update under
user OAuth is documented by Google and not observed here.

The twenty specialized methods (issue #5) accept already-held scopes; no
scope was added. The live reference audit below was fetched on 2026-09-19.
All candidates pass the user-OAuth rule, so none is added to the never-offered
table. The CSE descriptions distinguish administrators impersonating other
users from users managing their own configuration; only the former require a
delegated service account. Run live on 2026-09-19 against self-made messages
that were deleted afterward: `get_profile`, `insert_message`, `import_message`,
and `list_history` (which reported both new messages from the profile's
`historyId`). On an account without the features, the S/MIME reads answer HTTP
403 "Feature not enabled" and the CSE reads HTTP 403 "CSE is not enabled."; the
sixteen S/MIME and CSE methods therefore have stub-client unit coverage only.

History returns one page, its continuation token, and a mailbox checkpoint.
`maxResults` follows the REST range (default 100, maximum 500); no messages are
hydrated. Specific change arrays retain message IDs, thread IDs, and returned
label IDs. Save the checkpoint only after consuming every page. A starting ID
comes from a projected message, thread, or `get_profile` ([profile](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users/getProfile)),
or previous history response. An expired or invalid ID returns HTTP 404 and
requires a full resync. `get_profile` fetches a fresh profile on every call;
only the compose sender address is cached by the shared profile helper.

Insert and import accept exactly one whole RFC 822 message source. Supply
base64url `raw` for JSON transfers up to 25 MiB decoded or an absolute local
`path` for a `message/rfc822` media upload up to 150 MiB (157286400 bytes).
The `path` never reaches the suite's config directory, client secret, or token
override; with `GOOGLE_MCP_FILES_DIR` set it must resolve inside that directory
([File paths](../auth/README.md#file-paths)).
Both paths preserve labels and query parameters and bypass the compose builder.
Gmail may reject smaller messages. Insert
bypasses most scanning; import uses delivery classification without SPF checks
and can extract Calendar meetings. Neither sends mail. Both are additive,
non-idempotent, and closed-world: even `deleted` applies only to the new message,
placing it in Workspace Vault rather than deleting existing mailbox data.

S/MIME outputs contain public certificates only, omitting `pkcs12` and
`encryptedKeyPassword`. The resource calls pkcs12 base64-encoded; the
[S/MIME guide](https://developers.google.com/workspace/gmail/api/guides/smime_certs)
specifically demonstrates Base64URL encoding, which the input follows. The guide
states: "gmail.settings.basic: Required to update the primary SendAs S/MIME."
It also states: "gmail.settings.sharing: Required to update the custom from S/MIME."
Accordingly, writes are documented for the primary address only. Deleting a
certificate prevents decrypting mail encrypted to that key; revoke it with its
issuer first. Choosing a default clears the previous default.

CSE input key configurations and private metadata variants are mutually exclusive;
output-only IDs and input-only pkcs7 are separated. Projections retain only
documented output metadata, including potentially sensitive `kaclsData`, and
drop nulls and unknown enum states. Disabling a key removes decryption and
signing access, so it is destructive but reversible with enable. Obliteration
requires more than 30 disabled days and cannot be undone. Identity deletion
cannot be restored; a new identity can reuse its configuration.

### Specialized method prerequisites

The [hosted S/MIME setup](https://knowledge.workspace.google.com/admin/gmail/advanced/turn-on-hosted-s-mime-for-message-encryption)
lists: "Supported editions for this feature: Frontline Plus; Enterprise Plus;
Education Fundamentals, Education Standard, and Education Plus."
The [S/MIME guide](https://developers.google.com/workspace/gmail/api/guides/smime_certs)
states: "An administrator must turn on hosted S/MIME for the domain for the certificates to work."

The [CSE setup overview](https://support.google.com/a/answer/14309952?hl=en)
lists: "Supported editions for this feature: Frontline Plus; Enterprise Plus;
Education Standard and Education Plus." It requires super administrator
privileges to manage CSE, including turning it on for users. The
[hardware key setup](https://support.google.com/a/answer/14153163) states:
"Requires having the Assured Controls or Assured Controls Plus add-on."
Hardware setup requires Windows 10 or later, a smart card reader, a smart card
with a private encryption key, the Hardware Key application, admin enablement,
and assignment to users. These prerequisites are setup requirements, not a
service-account-only restriction on the user's own CSE method calls.

### Specialized method OAuth audit

All scope abbreviations below expand to `https://www.googleapis.com/auth/gmail.`
plus the listed suffix; **mail** means `https://mail.google.com/`. Every accepted
scope from each page is listed, including scopes the suite does not request.
The quoted CSE sentence explicitly permits the user's own management path.
For other methods, the operation description and accepted scope together decide
eligibility; the description has no administrator-only or service-account-only
restriction.

| Candidate | Verdict | Accepted scopes | Google description sentence |
|-----------|---------|-----------------|-----------------------------|
| [`getProfile`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users/getProfile) | Shipped | `mail`, `modify`, `compose`, `readonly`, `metadata` | "Gets the current user's Gmail profile." |
| [`history.list`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.history/list) | Shipped | `mail`, `modify`, `readonly`, `metadata` | "Lists the history of all changes to the given mailbox." |
| [`settings.sendAs.smimeInfo.get`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs.smimeInfo/get) | Shipped | `settings.basic`, `mail`, `modify`, `readonly`, `settings.sharing` | "Gets the specified S/MIME config for the specified send-as alias." |
| [`settings.sendAs.smimeInfo.list`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs.smimeInfo/list) | Shipped | `settings.basic`, `mail`, `modify`, `readonly`, `settings.sharing` | "Lists S/MIME configs for the specified send-as alias." |
| [`settings.sendAs.smimeInfo.insert`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs.smimeInfo/insert) | Shipped | `settings.basic`, `settings.sharing` | "Insert (upload) the given S/MIME config for the specified send-as alias." |
| [`settings.sendAs.smimeInfo.setDefault`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs.smimeInfo/setDefault) | Shipped | `settings.basic`, `settings.sharing` | "Sets the default S/MIME config for the specified send-as alias." |
| [`settings.sendAs.smimeInfo.delete`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs.smimeInfo/delete) | Shipped | `settings.basic`, `settings.sharing` | "Deletes the specified S/MIME config for the specified send-as alias." |
| [`settings.cse.identities.create`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.cse.identities/create) | Shipped | `settings.basic`, `settings.sharing` | "For users managing their own identities and keypairs, requests require hardware key encryption turned on and configured." |
| [`settings.cse.identities.get`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.cse.identities/get) | Shipped | `settings.basic`, `mail`, `modify`, `readonly`, `settings.sharing` | "For users managing their own identities and keypairs, requests require hardware key encryption turned on and configured." |
| [`settings.cse.identities.list`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.cse.identities/list) | Shipped | `settings.basic`, `mail`, `modify`, `readonly`, `settings.sharing` | "For users managing their own identities and keypairs, requests require hardware key encryption turned on and configured." |
| [`settings.cse.identities.patch`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.cse.identities/patch) | Shipped | `settings.basic`, `settings.sharing` | "For users managing their own identities and keypairs, requests require hardware key encryption turned on and configured." |
| [`settings.cse.identities.delete`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.cse.identities/delete) | Shipped | `settings.basic`, `settings.sharing` | "For users managing their own identities and keypairs, requests require hardware key encryption turned on and configured." |
| [`settings.cse.keypairs.create`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.cse.keypairs/create) | Shipped | `settings.basic`, `settings.sharing` | "For users managing their own identities and keypairs, requests require hardware key encryption turned on and configured." |
| [`settings.cse.keypairs.get`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.cse.keypairs/get) | Shipped | `settings.basic`, `mail`, `modify`, `readonly`, `settings.sharing` | "For users managing their own identities and keypairs, requests require hardware key encryption turned on and configured." |
| [`settings.cse.keypairs.list`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.cse.keypairs/list) | Shipped | `settings.basic`, `mail`, `modify`, `readonly`, `settings.sharing` | "For users managing their own identities and keypairs, requests require hardware key encryption turned on and configured." |
| [`settings.cse.keypairs.enable`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.cse.keypairs/enable) | Shipped | `settings.basic`, `settings.sharing` | "For users managing their own identities and keypairs, requests require hardware key encryption turned on and configured." |
| [`settings.cse.keypairs.disable`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.cse.keypairs/disable) | Shipped | `settings.basic`, `settings.sharing` | "For users managing their own identities and keypairs, requests require hardware key encryption turned on and configured." |
| [`settings.cse.keypairs.obliterate`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.cse.keypairs/obliterate) | Shipped | `settings.basic`, `settings.sharing` | "For users managing their own identities and keypairs, requests require hardware key encryption turned on and configured." |
| [`messages.insert`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/insert) | Shipped | `mail`, `modify`, `insert` | "Directly inserts a message into only this user's mailbox similar to IMAP APPEND , bypassing most scanning and classification." |
| [`messages.import`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/import) | Shipped | `mail`, `modify`, `insert` | "Imports a message into only this user's mailbox, with standard email delivery scanning and classification similar to receiving via SMTP." |

### Extension beyond the documented projection

GA `Message` and the extended `Thread` expose optional REST `historyId` fields
for bootstrapping `history.list`. Missing or null values are
omitted. `get_profile` also exposes the current mailbox checkpoint, alongside
the email address and message and thread counts. Its shared `fetchProfile`
helper is uncached so checkpoints remain fresh; `senderAddress` retains only
its existing per-client cache of the stable email address.

The [GA get_thread reference](https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/get_thread)
matches all four tool hints and the input formats. METADATA_ONLY excludes
subjects and snippets. MINIMAL adds both. PLAIN_TEXT (also the omitted and
unspecified default) adds plain text and attachment details. FULL_CONTENT
adds HTML. The REST projector decodes MIME parts without an HTML renderer,
so HTML-only messages lack Google's synthesized plain text. Request
FULL_CONTENT for those messages. The shared Message schema also serves REST
methods, but get_thread emits only the fields listed for each GA format.

Thread retains optional historyId for list_history. The Gmail link uses the
thread ID, and messageCount comes from the returned messages array, so an
unknown count stays absent.

[search_threads](https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/search_threads)
matches the GA views and all four annotations. IDs only returns just the ID.
Other views fetch thread metadata and retain the suite's optional historyId
and structured addresses. GA caps previews at five without specifying which
five, so search returns the latest five in chronological order (one for
summary), counting all messages before truncation. Empty pages retain an
empty threads array and any next page token.

[threads.list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/list)
couples spam and trash in includeSpamTrash, so includeTrash includes both.
REST supplies threads, nextPageToken, and resultSizeEstimate (returned as
the decimal string resultCountEstimate). It provides no hosted security or
DLP omittedReasonCounts, including PROMPT_INJECTION_SUSPECTED. Search omits
omittedContent because neither page length nor the estimate identifies
policy exclusions.

[create_draft](https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/create_draft)
returns the draft ID and, when Gmail supplies the thread ID, that ID and a
Gmail drafts link built from it. The suite still requires a primary recipient
for compose consistency and threads replies without quoting the original
body, so callers control the exact text. It accepts base64 attachments and
`includeSignature` alongside the suite's local file support.
The suite keeps every `<img>` in `htmlBody`. Google's page says that with inline
attachments, "Other images in htmlBody are removed."

[list_drafts](https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/list_drafts)
requests metadata by default and for the unspecified view. Only draft and
thread IDs, recipients, and date are returned when available. DRAFT_VIEW_FULL
also projects subject, both MIME bodies, message ID, sender, snippet, label
IDs, and the Gmail link. Drafts retain structured addresses and the original
Date header for the same reasons as messages below. No draft operation requests
[RAW](https://developers.google.com/workspace/gmail/api/reference/rest/v1/Format),
so `raw` stays absent. Page sizes must be positive to request a usable page.

[REST drafts.list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/list)
returns draft stubs, a continuation token, and a size estimate. It supplies
no hosted security or DLP reason counts, including `PROMPT_INJECTION_SUSPECTED`.
We omit `omittedContent` because neither a short page nor the estimate
identifies a policy omission.

[REST messages](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages)
can be sparse, so only the message ID is required. Missing recipient headers
are omitted, while an explicitly empty list yields `[]`. Attachment metadata
uses the MIME part fields available, including named inline files without a
download ID. Only supplied IDs appear in `attachmentIds`. The message link uses
the same ID-based Gmail URL as `send_message`. The shared projection retains
the original RFC 5322 Date header instead of converting to GA UTC, to preserve
the sender's offset and nonstandard dates; `get_message`, `get_draft`, and
`update_draft` convert it to RFC 3339 UTC. Only `get_message` and `get_draft`
request RAW, so `raw` stays absent elsewhere. REST provides no forwarded Gmail
`originalMessageId`, which cannot be inferred from an Internet Message-ID or
reply headers.

Gmail holds a large text body apart from the message: its `text/plain` or
`text/html` part carries an `attachmentId` and no data (seen live from about
1 MB; a 0.5 MB body was still in place). `get_message`, `get_draft`, and
`update_draft` read such a body with
[`users.messages.attachments.get`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages.attachments/get)
and return it as `plaintextBody` or, for `FULL_CONTENT`, `htmlBody`; it is not
listed under `attachments` or `attachmentIds`. Only the part that is the body
is read, so a read costs at most two extra requests. A stored body over 25 MiB
is refused with an error. `MINIMAL` and `METADATA_ONLY` read no body, and `RAW`
is refused for a message or draft with a stored body, which is not body-only.
`update_draft` also reads a stored body it keeps, when neither `body` nor
`htmlBody` is supplied, before it replaces the message, so the kept body goes
into the new message.

One rule picks the body of each type (`text/plain`, `text/html`), stored or in
place. A file part is never the body, and neither is text inside one, even
when its data is in place. A file part has a filename, or an `attachment`
disposition together with an `attachmentId`. Of the text parts left, the first
with no `attachment` disposition on it or on a part around it is the body. A
text part with that disposition, no filename, and its data in place (seen
live) has no download ID and is not listed under `attachments`. It is the body
only when the message has no other body of that type, so it never displaces a
stored body, and beside another body of its type its text is not returned.
Text inside a part that carries the disposition is a body on the same terms.
Inside that part, text with no disposition of its own comes ahead of a sibling
that carries one, so a stored body there is read even when such a sibling,
with its data in place, precedes it.

That rule is the shared projection's, and it chooses the stored body the three
tools read, with one difference. `get_message`, `get_draft`, and `update_draft`
are stricter about text with its data in place: text that carries the
disposition, or sits inside a part that does, is never their body, so a message
with no other text of that type returns none. Such text does not stand in for a
stored body either. When no text of a type is free of the disposition, the
three tools read the first stored body of that type inside a part that carries
it, whatever text with its data in place precedes it there, and that stored
body is not listed under `attachments` or `attachmentIds`. A stored body they
read is returned wherever it sits.

`get_thread`, `list_drafts`, and `forward` do not read stored bodies, and they
differ in what is left. `get_thread` lists the part under `attachments` and
`attachmentIds`, so `download_attachment` can read it. A full `list_drafts`
view omits the stored body and carries no attachment IDs; read that draft with
`get_draft`. `forward` leaves the stored body out of the quoted original and
sends it on as a file named `attachment`. Where the stored body is not read,
the next text part of that type with its data in place, when the message has
one, is returned as the body in its stead.

In the shared projection, `sender` and the `to`/`cc`/`bcc` recipient fields
are structured `EmailAddress` objects (`{ name?, address }`), not bare strings,
so callers can act on the display name rather than infer it from the address.
Address headers are parsed with `addressparser` (RFC 5322: quoted names,
escaped commas, groups). `get_message`, `get_draft`, `update_draft`, and
`send_message` return the GA address strings instead.

The address shape is asymmetric by direction: compose **inputs** (`to`/`cc`/`bcc`
on send/draft tools) are plain address strings handed to the MIME builder, while
projected **outputs** (`toRecipients`/`ccRecipients`/`bccRecipients`, `sender`)
are structured `EmailAddress` or, on the four tools above, address strings. Inbound parsing and outbound assembly are
different operations and intentionally do not share a type.

Before replacing the message, `update_draft` reads the draft and carries over
its `threadId`, `In-Reply-To`, and `References`. It keeps the existing subject
when omitted. Changing the subject can move the draft to a different thread.

`create_draft` and `send_message` derive
an HTML alternative when given `body` without `htmlBody`. Google's
`create_draft` page defines `body` as plain text, treated as the plain-text
alternative only when `htmlBody` is also provided; here `body` alone becomes
a `multipart/alternative` message whose HTML part (last, so most clients
display it) renders the text as written: line breaks, indentation, runs of
spaces, and tabs are kept, and only blank leading and trailing lines are
dropped. A supplied `htmlBody` replaces the derived HTML. Both text parts are sent
quoted-printable, so no body line approaches RFC 5322's 998-octet limit.
`update_draft` derives nothing: a `body` sent alone leaves the draft without
an HTML part.

The compose operations (`create_draft`, `update_draft`, `send_message`) accept
an optional `attachments` array of base64 `Attachment` entries (`content`,
`filename?`, `mimeType?`, and `inline?`), with a combined decoded limit of
25 MiB. `create_draft` also accepts `AttachmentFile` entries (`path`,
`filename?`, `mimeType?`) in the same array, a suite extension under the same
limit: the server reads each local file (issue #101). `update_draft` and
`send_message` take no paths. For inline images, set `inline: true` and
use `src="cid:attN"` in `htmlBody`, counting all entries from zero. Other
entries are downloads. `update_draft` and `send_message` remove every other
`<img>` from `htmlBody`.
With `includeSignature: true`, `create_draft` and `send_message` append the
sender's Gmail web signature to the supplied or derived HTML, leaving plain
text unchanged. The default is false.

Attachment paths, and `download_attachment`'s `savePath` (another suite
extension, which writes the decoded bytes to a local file instead of returning
them), never reach the suite's config directory, client secret, or token
override; with `GOOGLE_MCP_FILES_DIR` set they must resolve inside that
directory ([File paths](../auth/README.md#file-paths)).

All compose calls upload `message/rfc822`
media alongside JSON metadata, without outer base64url encoding (`send_message`
with `draftId` uploads nothing). The complete
MIME-encoded message, including headers, bodies, and attachments, is capped at
36,700,160 bytes (35 MiB). Attachment base64 encoding and line folding count
against this limit; decoded attachment size alone does not determine whether
a message fits. Oversize messages fail locally with the measured size and limit.

Issue #103 is addressed by media upload and encoded-size validation. Google's
[discovery document](https://gmail.googleapis.com/$discovery/rest?version=v1)
publishes the same maximum for simple and resumable uploads; resumable upload
would improve interruption recovery, but would not allow larger messages.

## Intentionally not exposed

Classification labels are Workspace-only and use Drive Labels IDs. The suite
omits `addClassificationLabels` and `removeClassificationLabelIds` from both
[`ModifyMessageRequest`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/modify)
and [`BatchModifyMessagesRequest`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/batchModify)
and omits [`Message.classificationLabelValues`](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages)
from output.

The PUT methods `labels.update` and `sendAs.update` are skipped in favor of
their patches: `update_label` wraps `labels.patch` and `update_send_as` wraps
`sendAs.patch`. A full replacement over a lossy projection can clobber the
fields omitted from a request, including label visibility settings.
A patch leaves those fields alone.
`update_send_as` accepts every field writable under user OAuth; `update_label`
edits a label's display name, color, and visibility settings. The four settings updates stay PUTs because
Gmail publishes no patch for them, and each settings resource is projected
whole.

## Never offered under user OAuth

These REST methods require delegated service accounts; the suite uses user
OAuth and does not request `gmail.settings.sharing`. Delegate reads list accepted
user scopes but still explicitly require service account clients in their
descriptions. The table lists every accepted scope, not just the sharing scope.

| REST method | Required scope | Google's sentence | Reference |
|-----------|----------------|-------------------|-----------|
| `settings.updateAutoForwarding` | `https://www.googleapis.com/auth/gmail.settings.sharing` | "This method is only available to service account clients that have been delegated domain-wide authority." | [settings.updateAutoForwarding](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings/updateAutoForwarding) |
| `sendAs.create` | `https://www.googleapis.com/auth/gmail.settings.sharing` | "This method is only available to service account clients that have been delegated domain-wide authority." | [sendAs.create](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs/create) |
| `sendAs.delete` | `https://www.googleapis.com/auth/gmail.settings.sharing` | "This method is only available to service account clients that have been delegated domain-wide authority." | [sendAs.delete](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs/delete) |
| `sendAs.verify` | `https://www.googleapis.com/auth/gmail.settings.sharing` | "This method is only available to service account clients that have been delegated domain-wide authority." | [sendAs.verify](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs/verify) |
| `forwardingAddresses.create` | `https://www.googleapis.com/auth/gmail.settings.sharing` | "This method is only available to service account clients that have been delegated domain-wide authority." | [forwardingAddresses.create](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.forwardingAddresses/create) |
| `forwardingAddresses.delete` | `https://www.googleapis.com/auth/gmail.settings.sharing` | "This method is only available to service account clients that have been delegated domain-wide authority." | [forwardingAddresses.delete](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.forwardingAddresses/delete) |
| `delegates.create` | `https://www.googleapis.com/auth/gmail.settings.sharing` | "This method is only available to service account clients that have been delegated domain-wide authority." | [delegates.create](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.delegates/create) |
| `delegates.get` | `https://www.googleapis.com/auth/gmail.settings.basic`, `https://mail.google.com/`, `https://www.googleapis.com/auth/gmail.modify`, or `https://www.googleapis.com/auth/gmail.readonly` | "This method is only available to service account clients that have been delegated domain-wide authority." | [delegates.get](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.delegates/get) |
| `delegates.list` | `https://www.googleapis.com/auth/gmail.settings.basic`, `https://mail.google.com/`, `https://www.googleapis.com/auth/gmail.modify`, or `https://www.googleapis.com/auth/gmail.readonly` | "This method is only available to service account clients that have been delegated domain-wide authority." | [delegates.list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.delegates/list) |
| `delegates.delete` | `https://www.googleapis.com/auth/gmail.settings.sharing` | "This method is only available to service account clients that have been delegated domain-wide authority." | [delegates.delete](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.delegates/delete) |

`sendAs.verify` would send email to the alias owner and require destructive,
non-idempotent, and open-world annotations; `sendAs.delete` would be destructive.
Neither is shipped because both require delegated service accounts. The issue's
`forwardingAddresses.verify` candidate has no REST reference page (404), and the
resource's Methods section has no verify entry.

## Deferred

Tracked as issues, not missing by accident:

- **Push notifications** (`users.watch` and `users.stop`, which start and
  stop mailbox change notifications to a Cloud Pub/Sub topic): issue #136.
