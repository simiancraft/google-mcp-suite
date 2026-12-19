## [2.0.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.121.0...v2.0.0) (2026-12-19)

### ⚠ BREAKING CHANGES

* **gmail:** Eleven Gmail operations now follow Google's GA tool pages instead of the REST reference. No operation is renamed: `get_message`, `get_draft`, `send_message`, `update_draft`, `update_label`, `create_filter`, `list_filters`, `trash_message`, `trash_thread`, `untrash_message`, and `untrash_thread` keep their names. Their inputs, outputs, and hints change as listed, old to new.
    - `update_label`: input `name` is now `displayName`. `labelId` and
      `color` are unchanged. New inputs: `colorPreset` (overrides `color`),
      `messageListVisibility`, and `labelListVisibility`. The output still
      names the label in `name`. `idempotentHint` true to false.
    - `create_filter`: `criteria.negatedQuery` is now
      `criteria.doesNotContainWords`, a list of words; write any other
      negated search with `-` terms in `criteria.query`. New input
      `criteria.containWords`. `criteria.query` cannot accompany either
      word list. `criteria.sizeComparison` values `smaller` and `larger`
      are now `SMALLER` and `LARGER`, and `size` and `sizeComparison` must
      be given together. `criteria.from` and `criteria.to` take a display
      name or an address alone. Removed without a replacement:
      `criteria.excludeChats` and `action.forward`; a forwarding filter can
      no longer be created, and `get_filter` still reads one.
      `criteria.subject`, `criteria.hasAttachment`, `action.addLabelIds`,
      and `action.removeLabelIds` are unchanged. The output uses the same
      criteria and action fields. `destructiveHint` true to false;
      `idempotentHint` false to true.
    - `list_filters`: was input-free and returned every filter; now takes
      `pageSize` (default 20, maximum 50) and `pageToken`, and returns
      `nextPageToken` while more remain. Each filter has the
      `create_filter` output shape, without `forward`, `excludeChats`, or
      `negatedQuery`.
    - `send_message`: `attachments` entries change from local files
      (`path`, `filename`, `mimeType`) to base64 content (`content`,
      `filename`, `mimeType`, `inline`), up to 25 MiB combined. `path` is
      removed; pass the bytes as `content`, or attach by path with
      `create_draft` and send that draft with the new `draftId`. `to` is
      required only without `draftId`. `to`, `cc`, and `bcc` accept bare
      email addresses only. New inputs: `draftId`, `replyThreadId`, and
      `includeSignature`. `subject`, `body`, `htmlBody`, and
      `replyToMessageId` are unchanged, except that `htmlBody` loses every
      `img` that does not reference an inline attachment. The output is
      now `id`, `threadId`, and `viewUrl`, plus `labelIds` for a sent
      draft, not the full message. `destructiveHint` true to false.
    - `update_draft`: `attachments` entries change from local files to
      base64 content, as for `send_message`; `path` is removed, and
      `create_draft` still accepts paths. `to` is now optional. Omitted or
      empty `to`, `cc`, `bcc`, and `subject` keep the draft's values; `cc`
      and `bcc` were cleared by omission before. Omitting both `body` and
      `htmlBody` keeps the current bodies; it emptied them before. `body`
      alone no longer derives an HTML part, and supplying one format
      clears the other. Recipients accept bare email addresses only.
      `draftId` is unchanged. The output is the `get_draft` shape below.
      `idempotentHint` true to false.
    - `get_message`: `messageId` is unchanged. `messageFormat` gains
      `METADATA_ONLY`, `PLAIN_TEXT`, and `RAW`, and its default changes
      from `FULL_CONTENT` to `PLAIN_TEXT`; request `FULL_CONTENT` for
      `htmlBody`, `threadId`, `historyId`, `internalDate`, and
      `sizeEstimate`. Output `sender`, `toRecipients`, `ccRecipients`, and
      `bccRecipients` change from name and address objects to address
      strings, with names in `addressDisplayNames`. `date` changes from
      the RFC 5322 header to RFC 3339 UTC. `labelIds` lists system and
      user labels only.
    - `get_draft`: `draftId` is unchanged. New input `messageFormat`,
      default `PLAIN_TEXT`; it always returned the full draft before, so
      request `FULL_CONTENT` for `htmlBody`. Output addresses and `date`
      change as for `get_message`, without `addressDisplayNames`, and
      `viewUrl` now opens the draft's compose view.
    - `trash_message` and `untrash_message`: `messageId` is unchanged. The
      output changes from the message to an empty object.
    - `trash_thread` and `untrash_thread`: `threadId` is unchanged. The
      output changes from the thread to an empty object.

### Features

* **gmail:** serve the eleven GA-named operations from the toolset ([103ed36](https://github.com/simiancraft/google-mcp-suite/commit/103ed36b62cb00277dc1ab90da46b16ff93d2931))
