# Gmail tool coverage

Tracks what this server exposes against Google's surface, so gaps are visible.
Two reference surfaces: the **MCP toolset** (Google's curated tool list) and the
**discovery document** (every REST method).

- MCP reference: `https://developers.google.com/workspace/gmail/api/reference/mcp`
- Discovery: `https://gmail.googleapis.com/$discovery/rest?version=v1`

## Tools: the MCP toolset (`tools/`, 10 of 10)

Every tool on the MCP reference is implemented (`tools/`). Each `schema.ts` cites
its page.

`search_threads`, `get_thread`, `list_drafts`, `create_draft`, `list_labels`,
`create_label`, `label_message`, `label_thread`, `unlabel_message` ⚠️,
`unlabel_thread` ⚠️.

Each tool also transcribes the Tool Annotations published on its MCP page,
with one corrected deviation: `list_drafts`' page marks all four hints false
(not even read-only), contradicting its sibling lists (`list_labels`,
`search_threads`); a list cannot modify the account, so it is annotated
read-only here.

## Methods: REST reference (`methods/`, 37)

Operations beyond the MCP toolset, sourced from the REST reference.

| Resource | Implemented |
|----------|-------------|
| messages | `get_message`, `list_messages`, `send_message` ⚠️, `trash_message` ⚠️, `untrash_message`, `delete_message` ⚠️, `download_attachment`, `batch_modify_messages` ⚠️, `batch_delete_messages` ⚠️ |
| drafts | `get_draft`, `update_draft`, `delete_draft` ⚠️, `send_draft` ⚠️ |
| labels | `get_label`, `update_label`, `delete_label` ⚠️ |
| threads | `trash_thread` ⚠️, `untrash_thread`, `delete_thread` ⚠️ |
| settings | `get_vacation`, `update_vacation` ⚠️, `get_auto_forwarding`, `get_imap`, `update_imap` ⚠️, `get_pop`, `update_pop` ⚠️, `get_language`, `update_language` |
| sendAs | `get_send_as`, `list_send_as`, `update_send_as` |
| forwardingAddresses | `get_forwarding_address`, `list_forwarding_addresses` |
| filters | `create_filter` ⚠️, `get_filter`, `list_filters`, `delete_filter` ⚠️ |

⚠️ = destructive (`destructiveHint`): a removal (delete, trash, unlabel), a
send, or a standing side effect like a forwarding filter, a vacation responder,
or an IMAP or POP rule that deletes mail as clients act.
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
Signatures apply to new mail composed in the Gmail web UI, not messages
assembled by this server.

Forwarding reads expose destinations and verification without enabling mail
forwarding or sending email. All five methods have stub-client tests and were
run live on 2026-09-19 against a primary address, `update_send_as` with
unchanged values.
No custom alias was available, so the refusal of a non-primary update under
user OAuth is documented by Google and not observed here.

### Extension beyond the documented projection

The `Message` and `Draft` shapes carry **both** `plaintextBody` and `htmlBody`
(Google's MCP projection documents only `plaintextBody`). Both are extracted from
the MIME tree.

`sender` and the `to`/`cc`/`bcc` recipient fields are structured `EmailAddress`
objects (`{ name?, address }`), not bare strings, so callers can act on the
display name rather than infer it from the address. Address headers are parsed
with `addressparser` (RFC 5322: quoted names, escaped commas, groups).

The address shape is asymmetric by direction: compose **inputs** (`to`/`cc`/`bcc`
on send/draft tools) are plain address strings handed to the MIME builder, while
projected **outputs** (`toRecipients`/`ccRecipients`/`bccRecipients`, `sender`)
are structured `EmailAddress`. Inbound parsing and outbound assembly are
different operations and intentionally do not share a type.

The compose operations (`create_draft`, `update_draft`, `send_message`) derive
an HTML alternative when given `body` without `htmlBody`. Google's
`create_draft` page defines `body` as plain text, treated as the plain-text
alternative only when `htmlBody` is also provided; here `body` alone becomes
a `multipart/alternative` message whose HTML part (last, so most clients
display it) renders the text as written: line breaks, indentation, runs of
spaces, and tabs are kept, and only blank leading and trailing lines are
dropped. A supplied `htmlBody` is used unchanged. Both text parts are sent
quoted-printable, so no body line approaches RFC 5322's 998-octet limit.
`get_draft` reads the derived part back as `htmlBody`, so revising a draft
means sending the new `body` without that `htmlBody`.

The compose operations (`create_draft`, `update_draft`, `send_message`) accept
an optional `attachments` array (`AttachmentFile`: `path`, `filename?`,
`mimeType?`), a suite extension: Google's `create_draft` page documents the
same key with a different shape (inline `Attachment` objects with base64
`content`), while each entry here names a local file. The server reads each
path and assembles the MIME message itself (issue #101); transcribing the
page's inline entries and its `includeSignature` flag is issue #138.
Attachments are delivered
as downloads, not inline images. All compose calls upload `message/rfc822`
media alongside JSON metadata, without outer base64url encoding. The complete
MIME-encoded message, including headers, bodies, and attachments, is capped at
36,700,160 bytes (35 MiB). Attachment base64 encoding and line folding count
against this limit; decoded attachment size alone does not determine whether
a message fits. Oversize messages fail locally with the measured size and limit.

Issue #103 is addressed by media upload and encoded-size validation. Google's
[discovery document](https://gmail.googleapis.com/$discovery/rest?version=v1)
publishes the same maximum for simple and resumable uploads; resumable upload
would improve interruption recovery, but would not allow larger messages.

## Intentionally not exposed

The PUT methods `labels.update` and `sendAs.update` are skipped in favor of
their patches: `update_label` wraps `labels.patch` and `update_send_as` wraps
`sendAs.patch`. A full replacement over a lossy projection can clobber the
fields the projection drops (the `Label` projection omits both list-visibility
settings, which `labels.update` requires), while a patch leaves them alone.
`update_send_as` accepts every field writable under user OAuth; `update_label`
edits a label's name and color. The four settings updates stay PUTs because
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

- **Niche / specialized** (history, S/MIME, CSE, message insert/import): issue #5.
- **`create_draft` inline attachments and `includeSignature`** (documented on
  Google's toolset page, not yet transcribed): issue #138.
