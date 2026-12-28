## [3.1.2](https://github.com/simiancraft/google-mcp-suite/compare/v3.1.1...v3.1.2) (2026-12-28)

## [3.1.1](https://github.com/simiancraft/google-mcp-suite/compare/v3.1.0...v3.1.1) (2026-12-28)

## [3.1.0](https://github.com/simiancraft/google-mcp-suite/compare/v3.0.0...v3.1.0) (2026-12-21)

### Features

* **chat:** upload and download attachment media ([8350858](https://github.com/simiancraft/google-mcp-suite/commit/83508588c551b6840e7dc0d88da1715293581a09))

### Bug Fixes

* **chat:** bound the upload_media file read at one byte past the limit ([bffc353](https://github.com/simiancraft/google-mcp-suite/commit/bffc35316d37b26a9cdbce988aec556a0807dde2))
* **chat:** keep the file at savePath until a download completes ([9aec405](https://github.com/simiancraft/google-mcp-suite/commit/9aec4052627796d739baefe6aefde1768df581bd))
* **chat:** open an upload_media path without waiting on a FIFO ([3c10b13](https://github.com/simiancraft/google-mcp-suite/commit/3c10b13796f8e70ccc8a3a343aef4f197d66b01f))

### Documentation

* **chat:** record the attachment media transport in COVERAGE ([7d96933](https://github.com/simiancraft/google-mcp-suite/commit/7d969336cdd944d7cbbfdc59e384dc274b21b624))

## [3.0.0](https://github.com/simiancraft/google-mcp-suite/compare/v2.7.0...v3.0.0) (2026-12-20)

### ⚠ BREAKING CHANGES

* **sheets:** `get_spreadsheet` is now Google's GA tool. It takes `spreadsheetId`, `includeGridData`, `fields`, `ranges`, and `commentsIncluded`, refuses `commentsViewMode`, returns the REST Spreadsheet resource under `content` in place of the projection, and carries `openWorldHint` true. The REST method that held the name is now `rest_get_spreadsheet`, with its arguments, projection, and hints unchanged. To keep the projection, call `rest_get_spreadsheet` with the same arguments. To adopt the tool, replace `commentsViewMode: "COMMENTS_VIEW_MODE_INCLUDED"` with `commentsIncluded: true` and read `content`; a sheet's ID moves from `sheets[].sheetId` to `content.sheets[].properties.sheetId`.
* **sheets:** Sheets `append_values` and `batch_clear_values` now follow Google's GA tool pages. The REST methods that held those names are served as `rest_append_values` and `rest_batch_clear_values`, unchanged otherwise.
    - `append_values`: takes `spreadsheetId`, `range`, and `values` only, and stores each value as given (RAW). `valueInputOption` was required and is now refused, so every existing call fails by name until it moves to `rest_append_values` or drops its options. The output is the REST response under `content`. `openWorldHint` false to true.
    - `batch_clear_values`: the arguments are unchanged, so an existing call still clears, but the cleared ranges moved from top-level `clearedRanges` to `content.clearedRanges`, and an empty `ranges` list is forwarded where it was refused. `destructiveHint` true to false; `idempotentHint` true to false, so the call is no longer replayed after a credential refresh; `openWorldHint` false to true.
* **sheets:** Sheets `get_values` and `update_values` now follow Google's GA tool pages. The REST methods that held those names are served as `rest_get_values` and `rest_update_values`, unchanged otherwise.
    - `get_values`: takes `spreadsheetId` and `range` only. `majorDimension`, `valueRenderOption`, and `dateTimeRenderOption` are refused; send such a call to `rest_get_values`. The output is `range` and `values`, without `majorDimension`. `openWorldHint` false to true.
    - `update_values`: takes `spreadsheetId`, `range`, and `values` only, and stores each value as given (RAW). `valueInputOption` was required and is now refused, so every existing call fails by name until it moves to `rest_update_values` or drops its options. The output is the REST response under `content`. `idempotentHint` true to false; `openWorldHint` false to true.
    - `update_formulas` is new: write formulas there, not through `update_values`.
* **sheets:** Sheets `insert_dimension` now follows Google's GA tool page. The REST method that held the name is served as `rest_insert_dimension`, unchanged otherwise.
    - `insert_dimension`: takes `spreadsheetId`, `sheetId`, `dimension`, `startIndex`, `endIndex`, and optional `inheritFromBefore` at the top level. `range` was required and is now refused, so every existing call fails by name until it moves to `rest_insert_dimension` or flattens `range`. The output is the batchUpdate response under `content`, in place of the top-level `spreadsheetId`. `openWorldHint` false to true.
    - `copy_sheet_to_another_spreadsheet` is new; `copy_sheet` is unchanged.

### Features

* **sheets:** serve append_values and batch_clear_values from the GA toolset ([0471d09](https://github.com/simiancraft/google-mcp-suite/commit/0471d09ccf343e7a5bee2a31fc10cfc4209fb71d)), references [#242](https://github.com/simiancraft/google-mcp-suite/issues/242)
* **sheets:** serve get_values, update_values, and update_formulas from the GA toolset ([9a99610](https://github.com/simiancraft/google-mcp-suite/commit/9a996104e8a77b8ecf385191062ca68d36532634)), references [#240](https://github.com/simiancraft/google-mcp-suite/issues/240)
* **sheets:** serve Google's get_spreadsheet tool and rename the method rest_get_spreadsheet ([9e7266a](https://github.com/simiancraft/google-mcp-suite/commit/9e7266ac2cb31d9052bb2711b39d2798e32a8a42)), references [#239](https://github.com/simiancraft/google-mcp-suite/issues/239)
* **sheets:** serve insert_dimension and copy_sheet_to_another_spreadsheet from the GA toolset ([fd46fc6](https://github.com/simiancraft/google-mcp-suite/commit/fd46fc6ec6dafd40ea5c2ea49ecf9e427a85aa2b)), references [#241](https://github.com/simiancraft/google-mcp-suite/issues/241)

### Documentation

* **sheets:** name get_spreadsheet as the one GA tool still planned ([2750c90](https://github.com/simiancraft/google-mcp-suite/commit/2750c908de920c22a2b5c340f821f6a0985ccf25))

## [2.7.0](https://github.com/simiancraft/google-mcp-suite/compare/v2.6.0...v2.7.0) (2026-12-20)

### Features

* **sheets:** serve update_spreadsheet beside the purpose-named edits ([9ceaafe](https://github.com/simiancraft/google-mcp-suite/commit/9ceaafef06387c67ca4de3a48cd0a0c1d8f141c8)), references [#461](https://github.com/simiancraft/google-mcp-suite/issues/461) [#469](https://github.com/simiancraft/google-mcp-suite/issues/469)

### Bug Fixes

* **lib:** render a multi-line capability description as one table row ([9f0df60](https://github.com/simiancraft/google-mcp-suite/commit/9f0df607cd38a4adc95a991a5a0d31d276a1c734))

### Documentation

* **sheets:** link [#461](https://github.com/simiancraft/google-mcp-suite/issues/461) in the content.status coverage note ([bdb0137](https://github.com/simiancraft/google-mcp-suite/commit/bdb013715acf4e52a3e93cf93ba0198beb1f83c8))

## [2.6.0](https://github.com/simiancraft/google-mcp-suite/compare/v2.5.0...v2.6.0) (2026-12-20)

### Features

* **sheets:** add the unregistered update_spreadsheet operation ([5e9457a](https://github.com/simiancraft/google-mcp-suite/commit/5e9457a8710dcc84e42cb22fce99b0a848194d5d))

### Bug Fixes

* **sheets:** declare update_spreadsheet's output content optional ([363209b](https://github.com/simiancraft/google-mcp-suite/commit/363209b5567007f1a6fa2bfd0c8fd25e190a1ab3))
* **sheets:** transcribe update_spreadsheet's full description from its reference page ([d951717](https://github.com/simiancraft/google-mcp-suite/commit/d951717afd6cdda4137b6edd72e86388db955b41))

### Documentation

* **sheets:** correct the batchUpdate request kind count in applyRequest's TSDoc ([0052f71](https://github.com/simiancraft/google-mcp-suite/commit/0052f71355b9735e07ba394901383773af9b9d19))

## [2.5.0](https://github.com/simiancraft/google-mcp-suite/compare/v2.4.0...v2.5.0) (2026-12-20)

### Features

* **doctor:** register slides as implemented with a live probe ([f0f8171](https://github.com/simiancraft/google-mcp-suite/commit/f0f8171d18a60b09e8780d6ef684944c64feb91e)), references [#165](https://github.com/simiancraft/google-mcp-suite/issues/165)

## [2.4.0](https://github.com/simiancraft/google-mcp-suite/compare/v2.3.0...v2.4.0) (2026-12-19)

### Features

* **sheets:** accept dropdown chip fields in set_data_validation ([f0baea1](https://github.com/simiancraft/google-mcp-suite/commit/f0baea1fe261836551121ff01addc40e7c9b6720))

### Refactoring

* **sheets:** take the customUiMode vocabulary from the readout entity ([f694bbf](https://github.com/simiancraft/google-mcp-suite/commit/f694bbf12485177fd237964fd5e33a2c067f3c6e))

## [2.3.0](https://github.com/simiancraft/google-mcp-suite/compare/v2.2.2...v2.3.0) (2026-12-19)

### Features

* **suite:** declare the MCP registry entry ([04392e2](https://github.com/simiancraft/google-mcp-suite/commit/04392e2bfd5783d15abac9d6afb0f01e1d680b27))

### Documentation

* **install:** name host among the names the front door dispatches ([18d58e8](https://github.com/simiancraft/google-mcp-suite/commit/18d58e85a7c15c36aaed3ea37ad95b0f44ebfb83))
* **install:** reuse an installed OAuth client in llms-install.md ([b9be1c5](https://github.com/simiancraft/google-mcp-suite/commit/b9be1c54ea478ac244d0d4c108b3dafe773a6ea4))
* **install:** walk the OAuth client setup in llms-install.md ([9ccc707](https://github.com/simiancraft/google-mcp-suite/commit/9ccc707b73c8568e7f416da3ad9f6a6c155e819c))
* **provisioning:** keep an installed OAuth client when saving a new one ([ca5b78d](https://github.com/simiancraft/google-mcp-suite/commit/ca5b78d73f0f16dd4c1d3e074c12de3ac99836be))
* **readme:** add VS Code and Cursor install links ([759f928](https://github.com/simiancraft/google-mcp-suite/commit/759f928d682a13aee86410b716b82148dd0d7a8d))
* **readme:** give each VS Code install link its own account input ([d7a9efd](https://github.com/simiancraft/google-mcp-suite/commit/d7a9efd48fd09237073f6e3d2e884020b4aa7dc2))

## [2.2.2](https://github.com/simiancraft/google-mcp-suite/compare/v2.2.1...v2.2.2) (2026-12-19)

## [2.2.1](https://github.com/simiancraft/google-mcp-suite/compare/v2.2.0...v2.2.1) (2026-12-19)

### Documentation

* generate the prose operation counts from the registries ([69e19b9](https://github.com/simiancraft/google-mcp-suite/commit/69e19b92b36bf351b68ebe53507bfa9d0e6f2889))
* generate the remaining tool counts and the Sheets split ([e3dfaee](https://github.com/simiancraft/google-mcp-suite/commit/e3dfaeee7e60e1b39eec5e46d590dda79f3ddf32))
* put each marked count before its marker ([1dd90bb](https://github.com/simiancraft/google-mcp-suite/commit/1dd90bb6841f740ae4810e444ba829ef7a49ee5f))
* **sheets:** drop the hand-derived key totals from the wire migration ([f794e93](https://github.com/simiancraft/google-mcp-suite/commit/f794e930b97c04796e6a07853ca63bf0c8923040))
* stop asserting that the Sheets tool registry is empty ([c3ebaee](https://github.com/simiancraft/google-mcp-suite/commit/c3ebaeeba4dac118d6880b1ad4a9e3a515c032ed))
* stop listing by hand which services hold MCP tools ([f7b4bea](https://github.com/simiancraft/google-mcp-suite/commit/f7b4beacb40eecbd481372810dbe1ad2c19d1431))

## [2.2.0](https://github.com/simiancraft/google-mcp-suite/compare/v2.1.0...v2.2.0) (2026-12-19)

### Features

* **drive:** download a file to a guarded local path by long-running operation ([5ef7d79](https://github.com/simiancraft/google-mcp-suite/commit/5ef7d79a78196b00274d913cde6d9f0e9a8ddeca)), references [#424](https://github.com/simiancraft/google-mcp-suite/issues/424) [#38](https://github.com/simiancraft/google-mcp-suite/issues/38)

### Bug Fixes

* **drive:** keep the download URI out of content fetch errors ([4eb60fa](https://github.com/simiancraft/google-mcp-suite/commit/4eb60fad349c6704f05d0b3a2757a628c53c423d))
* **drive:** name download_file in the inline read cap refusals ([e7e3562](https://github.com/simiancraft/google-mcp-suite/commit/e7e3562cd3924b74967d761ea9a4c456d787a850)), references [#38](https://github.com/simiancraft/google-mcp-suite/issues/38) [#38](https://github.com/simiancraft/google-mcp-suite/issues/38) [#424](https://github.com/simiancraft/google-mcp-suite/issues/424) [#38](https://github.com/simiancraft/google-mcp-suite/issues/38)

## [2.1.0](https://github.com/simiancraft/google-mcp-suite/compare/v2.0.2...v2.1.0) (2026-12-19)

### Features

* **drive:** replace a blob's content from a guarded local path ([bd93c69](https://github.com/simiancraft/google-mcp-suite/commit/bd93c69425dde0821f08062113249a2a26454bd8)), references [#38](https://github.com/simiancraft/google-mcp-suite/issues/38)

### Bug Fixes

* **drive:** qualify update_file_from_path MIME wording for application/octet-stream files ([62218c5](https://github.com/simiancraft/google-mcp-suite/commit/62218c5a4f57710f57114525adcf2f08d38ecbe0))
* **drive:** refuse Workspace MIME types in any letter case in update_file_from_path ([3b06efa](https://github.com/simiancraft/google-mcp-suite/commit/3b06efa6ec03d87a475c4b3db3eb923a6b22d035))
* **drive:** state what update_file_from_path does with application/octet-stream ([8595871](https://github.com/simiancraft/google-mcp-suite/commit/8595871ca08cbcb3240b4117b7eaeede8909b3bd))

### Documentation

* **auth:** name update_file_from_path among the guarded path operations ([6a1d0c1](https://github.com/simiancraft/google-mcp-suite/commit/6a1d0c1ae91d96895c7190a28a5e4ca13f3e0eca))

## [2.0.2](https://github.com/simiancraft/google-mcp-suite/compare/v2.0.1...v2.0.2) (2026-12-19)

### Bug Fixes

* **gmail:** keep a read stored body through the unserved tools' file filters ([c038276](https://github.com/simiancraft/google-mcp-suite/commit/c0382766d4503de8b4304546ab591fc766621bf7))
* **gmail:** keep disposition-only text readable as the message body ([ef5096b](https://github.com/simiancraft/google-mcp-suite/commit/ef5096bbd9fa0830223d709ff8d8b933b60768c9))
* **gmail:** keep file parts out of the projected message body ([da99115](https://github.com/simiancraft/google-mcp-suite/commit/da99115197d18573d319897ff6de267b4ceefe7b))
* **gmail:** rank disposition-only text below a genuine message body ([d35a982](https://github.com/simiancraft/google-mcp-suite/commit/d35a98222f27fcc73edc59a121d61dcf19e47edf))
* **gmail:** rank inherited attachment disposition ahead of a sibling's own ([128c687](https://github.com/simiancraft/google-mcp-suite/commit/128c68784bed0dff97c75474d2dd160ef520ea55))
* **gmail:** read a stored body behind disposed text the tools strip ([9a124b7](https://github.com/simiancraft/google-mcp-suite/commit/9a124b7d20d4c50b6f49f881b2d45d4ff6fdb4e3))
* **gmail:** read text bodies that Gmail stores behind attachmentId ([7847786](https://github.com/simiancraft/google-mcp-suite/commit/7847786d37e6d4e775c5f22a7aaa0b8546f8e0dc))

### Refactoring

* **gmail:** drop the stored-body wrappers main left without a caller ([04c4f3d](https://github.com/simiancraft/google-mcp-suite/commit/04c4f3d808151d33aa5a141fe94d6ed9a36a974b))

## [2.0.1](https://github.com/simiancraft/google-mcp-suite/compare/v2.0.0...v2.0.1) (2026-12-19)

### Bug Fixes

* **calendar:** clear the old form when update_event switches times or reminders ([f7f7643](https://github.com/simiancraft/google-mcp-suite/commit/f7f7643bae70aad400a266ede4874168c28922c8)), references [#455](https://github.com/simiancraft/google-mcp-suite/issues/455)

### Documentation

* **calendar:** state that patch_event keeps an event's all-day or timed form ([b3e7792](https://github.com/simiancraft/google-mcp-suite/commit/b3e7792b12f077d903ed92309bbc30c8b7323a3c)), references [#455](https://github.com/simiancraft/google-mcp-suite/issues/455)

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

## [1.121.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.120.0...v1.121.0) (2026-12-19)

### Features

* **photos:** download picked media inline or to savePath ([a32e961](https://github.com/simiancraft/google-mcp-suite/commit/a32e9614836c98c55e0ad909e166edaba811c6ce))

### Bug Fixes

* **photos:** close a 401 body unread in download_media_item ([96c1d7f](https://github.com/simiancraft/google-mcp-suite/commit/96c1d7f21d4f1825650d3448e2de881b5732819f))
* **photos:** close a Node stream body in download_media_item ([f7b30b8](https://github.com/simiancraft/google-mcp-suite/commit/f7b30b8a50741e5a2ec20569b4d3b3d03641efa8))
* **photos:** keep the request path out of a transport failure message ([f3fc723](https://github.com/simiancraft/google-mcp-suite/commit/f3fc7233cbe48b19786f767ec13e26f269cdb0aa))
* **photos:** refuse a base URL ending in a bare ? or # ([c8eb559](https://github.com/simiancraft/google-mcp-suite/commit/c8eb559a14b14c188d7a34d95d8e84756deb5789)), references [#228](https://github.com/simiancraft/google-mcp-suite/issues/228)

## [1.120.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.119.0...v1.120.0) (2026-12-19)

### Features

* **chat:** add create_conversation ([3d11167](https://github.com/simiancraft/google-mcp-suite/commit/3d111678d7b9d26f326b56065e1a5948aefd780d))

### Bug Fixes

* **chat:** compare create_conversation members without Gmail dots ([4e8bacc](https://github.com/simiancraft/google-mcp-suite/commit/4e8bacc35b94385141136b077e4d12935a1d39c3))
* **chat:** never write direct message history in create_conversation ([3ed5376](https://github.com/simiancraft/google-mcp-suite/commit/3ed53762003db6b05061de51aafdc1ba1dfe13b0))

### Documentation

* **chat:** record the create_conversation partial mapping in COVERAGE.md ([f174c55](https://github.com/simiancraft/google-mcp-suite/commit/f174c559650dd512175f6c8391672a055f484e85))

## [1.119.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.118.0...v1.119.0) (2026-12-19)

### Features

* **calendar:** add watch_calendar_entries and watch_settings ([dd2cc44](https://github.com/simiancraft/google-mcp-suite/commit/dd2cc442373008431ba31d5f6da02ff67d3573bb)), references [#431](https://github.com/simiancraft/google-mcp-suite/issues/431)

### Documentation

* **readme:** parenthesize the Calendar change-notification list ([4a9d0c9](https://github.com/simiancraft/google-mcp-suite/commit/4a9d0c989d6320c8b41bc05dd8dfe6802a330133))

## [1.118.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.117.0...v1.118.0) (2026-12-19)

### Features

* **calendar:** add watch_acl_rules ([4255268](https://github.com/simiancraft/google-mcp-suite/commit/42552680539cf8056ff5144cf740323b37e00698)), references [#430](https://github.com/simiancraft/google-mcp-suite/issues/430)

## [1.117.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.116.0...v1.117.0) (2026-12-19)

### Features

* **sheets:** add get_spreadsheet_by_data_filter for filtered grid reads ([e5bd5f0](https://github.com/simiancraft/google-mcp-suite/commit/e5bd5f0bffdafbaa9da353d4999e6e46087db23d))

### Documentation

* **sheets:** qualify the get_spreadsheet_by_data_filter scope claim ([c9c52ee](https://github.com/simiancraft/google-mcp-suite/commit/c9c52eeac004eb417a1bd4d26fc4ac57bb56cdeb))

## [1.116.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.115.0...v1.116.0) (2026-12-19)

### Features

* **calendar:** resume ACL rule reads with syncToken ([8799586](https://github.com/simiancraft/google-mcp-suite/commit/879958607243429acea297a354d23190d0c23d78))

## [1.115.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.114.0...v1.115.0) (2026-12-19)

### Features

* **chat:** add mark_as_read ([10726e6](https://github.com/simiancraft/google-mcp-suite/commit/10726e6d39abe014f21676217fb13d46503842d7))
* **chat:** add mark_as_unread ([37fe1b3](https://github.com/simiancraft/google-mcp-suite/commit/37fe1b3880fdde8c8088594e36097188a6fd70de))

### Bug Fixes

* **chat:** refuse mark_as_unread timestamps outside the Timestamp range ([ddedfc5](https://github.com/simiancraft/google-mcp-suite/commit/ddedfc5553738eb05244e5ed20911f48bb8bc624))

### Documentation

* **chat:** point the read-state schemas at their index.ts source ([478a74e](https://github.com/simiancraft/google-mcp-suite/commit/478a74e00bf2557d8f6f2a1e54224a2f120d354f))
* **chat:** record the read-state partial mappings in COVERAGE.md ([c464567](https://github.com/simiancraft/google-mcp-suite/commit/c464567fcd0444e18667124e5bcd2dab3cf8d3b4))

## [1.114.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.113.1...v1.114.0) (2026-12-19)

### Features

* **sheets:** read ranges and grid data through get_spreadsheet ([3949d41](https://github.com/simiancraft/google-mcp-suite/commit/3949d41784b7a43cbb54cd292f94d969b1d30c34))

## [1.113.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.113.0...v1.113.1) (2026-12-19)

### Documentation

* **docs:** reconcile batchUpdate request coverage with the Discovery union ([2a9f901](https://github.com/simiancraft/google-mcp-suite/commit/2a9f901ca13ce279cb524a83e459471c1d6dbd89))

## [1.113.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.112.0...v1.113.0) (2026-12-19)

### Features

* **calendar:** resume list_calendar_entries with syncToken ([20daf94](https://github.com/simiancraft/google-mcp-suite/commit/20daf94fc0c7d5cdaf4a78633f3104bbfcecf23c))

## [1.112.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.111.0...v1.112.0) (2026-12-19)

### Features

* **chat:** get and update space notification settings ([c6e4591](https://github.com/simiancraft/google-mcp-suite/commit/c6e4591dd7eed1f54ca34244c49b732098613bf3))

## [1.111.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.110.0...v1.111.0) (2026-12-19)

### Features

* **drive:** export a native file to a guarded local path ([761c104](https://github.com/simiancraft/google-mcp-suite/commit/761c104b2c306df22c0a064bcfbe53041835080c)), references [#423](https://github.com/simiancraft/google-mcp-suite/issues/423) [#38](https://github.com/simiancraft/google-mcp-suite/issues/38)

### Bug Fixes

* **drive:** reject saveContent when the source fails before the pipeline starts ([6cf265a](https://github.com/simiancraft/google-mcp-suite/commit/6cf265ab16906fcec43d1add39542b7e9e882570))

## [1.110.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.109.0...v1.110.0) (2026-12-19)

### Features

* **chat:** add search_conversations ([8932c6d](https://github.com/simiancraft/google-mcp-suite/commit/8932c6deee7ae0633e64fbe89a55f17a6a3fc441))

### Bug Fixes

* **chat:** match group membership before the search_conversations name filter ([6d10d62](https://github.com/simiancraft/google-mcp-suite/commit/6d10d621f93d5fc80d0523bd9a6fbbb0947c1c44))

## [1.109.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.108.0...v1.109.0) (2026-12-19)

### Features

* **drive:** create a file from a guarded local path by resumable upload ([4e4f286](https://github.com/simiancraft/google-mcp-suite/commit/4e4f2866e989d9c1bec997b646b9a9f7fec8c4c6)), references [#422](https://github.com/simiancraft/google-mcp-suite/issues/422) [#38](https://github.com/simiancraft/google-mcp-suite/issues/38)

### Bug Fixes

* **drive:** open the upload path without blocking on a FIFO ([2469657](https://github.com/simiancraft/google-mcp-suite/commit/246965737769dc2ea71e2c9aab1b0d118e21f661))

## [1.108.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.107.0...v1.108.0) (2026-12-19)

### Features

* **drive:** add watch_changes, watch_file, and stop_channel ([0a6d76d](https://github.com/simiancraft/google-mcp-suite/commit/0a6d76d1adf34fd4a5692c0da912e637f886c58f)), references [#40](https://github.com/simiancraft/google-mcp-suite/issues/40) [#421](https://github.com/simiancraft/google-mcp-suite/issues/421)

## [1.107.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.106.0...v1.107.0) (2026-12-19)

### Features

* **drive:** add get_start_page_token and list_changes ([ff8cb50](https://github.com/simiancraft/google-mcp-suite/commit/ff8cb50eeb5e924a6819c82410ce6f7fcd334694)), references [#40](https://github.com/simiancraft/google-mcp-suite/issues/40) [#420](https://github.com/simiancraft/google-mcp-suite/issues/420)

## [1.106.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.105.1...v1.106.0) (2026-12-19)

### Features

* **calendar:** add watch_events and stop_channel ([0baeadf](https://github.com/simiancraft/google-mcp-suite/commit/0baeadf02b15c85c908f4c3db7c645ceb07b6025)), references [#429](https://github.com/simiancraft/google-mcp-suite/issues/429)

## [1.105.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.105.0...v1.105.1) (2026-12-19)

### Bug Fixes

* **calendar:** accept the unspecified notification level on delete and respond ([7a89da7](https://github.com/simiancraft/google-mcp-suite/commit/7a89da7f1979040e10a6e7b9e46a6de51922ae6b))
* **calendar:** limit list_calendars output to the four GA fields ([100f55f](https://github.com/simiancraft/google-mcp-suite/commit/100f55ff7650833bfb46d275076fc30108dfd38e))

### Documentation

* **calendar:** record the GA comparison for the remaining four tools ([881ee0e](https://github.com/simiancraft/google-mcp-suite/commit/881ee0ed14220b5354fff83889fd820323bb963a))
* **calendar:** rewrap the Event projection paragraph in COVERAGE ([faa8dd2](https://github.com/simiancraft/google-mcp-suite/commit/faa8dd2add5677f2caaf6d4304a3769ed32b9df0))

## [1.105.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.104.0...v1.105.0) (2026-12-19)

### Features

* **sheets:** define the grid readout, CellData projection, and fields mask ([90f9fab](https://github.com/simiancraft/google-mcp-suite/commit/90f9fab521997db0649756bf1d48018450a96f68))

## [1.104.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.103.0...v1.104.0) (2026-12-19)

### Features

* **slides:** add create_presentation from presentations.create ([0b3047f](https://github.com/simiancraft/google-mcp-suite/commit/0b3047fc2b0a1f68c0132815c5769c406969969d))

## [1.103.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.102.0...v1.103.0) (2026-12-19)

### Features

* **slides:** add read_slide_page_thumbnail ([4c8bb32](https://github.com/simiancraft/google-mcp-suite/commit/4c8bb3210e933324312ed34aec9a48520f433225))

## [1.102.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.101.0...v1.102.0) (2026-12-19)

### Features

* **chat:** add a person to a space ([e3fe4ed](https://github.com/simiancraft/google-mcp-suite/commit/e3fe4eddf43fcc22433581ab78d39488acfe056c))
* **chat:** list space memberships ([24c7abc](https://github.com/simiancraft/google-mcp-suite/commit/24c7abc455c48f3aff3f996ccb8f104180e16a1f))
* **chat:** remove a space member ([49bd492](https://github.com/simiancraft/google-mcp-suite/commit/49bd492df8fb6d87e3ad8ccb8c982214133b8362))
* **chat:** update a space member's role ([1635649](https://github.com/simiancraft/google-mcp-suite/commit/1635649c96d513333fb06e37dbc159f17fdf7e91))

## [1.101.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.100.0...v1.101.0) (2026-12-19)

### Features

* **slides:** add update_presentation batch tool ([90398d1](https://github.com/simiancraft/google-mcp-suite/commit/90398d1ed4841745c6cbc544e46c09c91cc5f30b))

### Documentation

* **slides:** explain the batchUpdate overlap in COVERAGE.md ([a0b4f41](https://github.com/simiancraft/google-mcp-suite/commit/a0b4f41664a2edbfb0cfe0e758ea9298231a2f55))

## [1.100.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.99.0...v1.100.0) (2026-12-19)

### Features

* **chat:** add add_reaction ([166c6aa](https://github.com/simiancraft/google-mcp-suite/commit/166c6aa042bb1ff698ac6d08fd326b213df71e24))
* **chat:** add send_message ([441b796](https://github.com/simiancraft/google-mcp-suite/commit/441b796a6d1050a3771439ae813a823d2f14c527))

### Bug Fixes

* **chat:** bound the send_message everyone-mention guard ([b7f14cb](https://github.com/simiancraft/google-mcp-suite/commit/b7f14cb79053fc5716bf834e02e90540941cbf37))
* **chat:** bound the send_message mention guard on unclosed tags ([27abe72](https://github.com/simiancraft/google-mcp-suite/commit/27abe72549a0dd584f84aacf31cb8efbf27dd23f))

## [1.99.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.98.0...v1.99.0) (2026-12-19)

### Features

* **gmail:** support inline attachments and web signatures in create_draft ([16a8457](https://github.com/simiancraft/google-mcp-suite/commit/16a84577824476b7c2da1ff7f33ce6f042266735))

### Bug Fixes

* **gmail:** reuse the shared attachment schema for create_draft ([9dc0320](https://github.com/simiancraft/google-mcp-suite/commit/9dc03208bf00fe4cd26c7c67a999dc1e91fb5d8e))

## [1.98.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.97.0...v1.98.0) (2026-12-19)

### Features

* **drive:** add share_file for email and public link grants ([70e7c00](https://github.com/simiancraft/google-mcp-suite/commit/70e7c00731c7d08e42832664a7dc6b39379497df))

### Bug Fixes

* **drive:** preserve the existing role on share_file expiration updates ([32a1083](https://github.com/simiancraft/google-mcp-suite/commit/32a1083b5675c14f8cce7640a488e1df927f941d))

### Documentation

* **drive:** explain why share_file cannot target Chat spaces ([f00910a](https://github.com/simiancraft/google-mcp-suite/commit/f00910a1639a2c5d48fc2bc09a42e5c6976e4c2e))

## [1.97.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.96.1...v1.97.0) (2026-12-19)

### Features

* **drive:** add permission reads and sharing writes ([b39be01](https://github.com/simiancraft/google-mcp-suite/commit/b39be01a7bc686a06fbcc3bb4029aec3c3676ed7))

## [1.96.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.96.0...v1.96.1) (2026-12-19)

### Bug Fixes

* **gmail:** align label creation and remove catalog pagination ([cd54b88](https://github.com/simiancraft/google-mcp-suite/commit/cd54b8823aaeb5c286124c3ad4c2283b0f432715))

## [1.96.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.95.0...v1.96.0) (2026-12-19)

### Features

* **photos:** list picked media items with metadata ([287c3fa](https://github.com/simiancraft/google-mcp-suite/commit/287c3fadc08d6a58a70bcfbc7dea9b50c7491085))

## [1.95.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.94.0...v1.95.0) (2026-12-19)

### Features

* **calendar:** add resumable event reads via events.list ([ba008c9](https://github.com/simiancraft/google-mcp-suite/commit/ba008c9426545f4e8642bdf053befa51af2d8075))

## [1.94.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.93.0...v1.94.0) (2026-12-19)

### Features

* **docs:** delete a whole comment thread by ID ([3da18d8](https://github.com/simiancraft/google-mcp-suite/commit/3da18d87326b7f7a6660c5664fa25cf5e296a092))

## [1.93.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.92.0...v1.93.0) (2026-12-19)

### Features

* **docs:** accept, reject, and delete suggestions by ID ([a68eebd](https://github.com/simiancraft/google-mcp-suite/commit/a68eebd25b5e50debebfccf263e599adcf4eab92))

## [1.92.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.91.0...v1.92.0) (2026-12-19)

### Features

* **auth:** add an authorized account to the roster ([c5ce0a7](https://github.com/simiancraft/google-mcp-suite/commit/c5ce0a7cacf273d3c279e2131ebd559fd33c2166))
* **auth:** verify the consenting Google account before saving ([d7d637c](https://github.com/simiancraft/google-mcp-suite/commit/d7d637cd991496e434d95acc2a4e1b763c526940))
* **host:** add a loopback health route and --healthcheck ([5873302](https://github.com/simiancraft/google-mcp-suite/commit/5873302678ada0e32d445b80b622a0b63958bdac))
* **host:** add the opt-in setup listener with login and status ([53bd283](https://github.com/simiancraft/google-mcp-suite/commit/53bd28382a6c7e28afac1b78a28fc3b8b2920454))
* **host:** authorize accounts from the setup page ([250bb9a](https://github.com/simiancraft/google-mcp-suite/commit/250bb9aa56d579b872bb7ae250d35d4f474f3d6c))
* **host:** install the OAuth client from the setup page ([c50a73b](https://github.com/simiancraft/google-mcp-suite/commit/c50a73b0faf2a6355b60d0deaa03ced7b2507c08))
* **host:** read the bearer token from GOOGLE_MCP_HOST_TOKEN_FILE ([1bd8627](https://github.com/simiancraft/google-mcp-suite/commit/1bd8627d71f9ce545f77e624a161d01ce1f9dbdb))
* **host:** read the roster when a session opens ([2235985](https://github.com/simiancraft/google-mcp-suite/commit/2235985f6b3303674071d6e7ed21956e576a21e3))
* **host:** reject browser origins on non-loopback binds ([d152c46](https://github.com/simiancraft/google-mcp-suite/commit/d152c461550e31ebabcac1e7e1af61bbe8440d9f))
* **host:** remove accounts from the setup page ([6b66d2e](https://github.com/simiancraft/google-mcp-suite/commit/6b66d2e9b0f149e4bab6ff3b5a83e10d2c86b64e))
* **serve:** add HTTP transport with /admin setup UI ([ddf7c33](https://github.com/simiancraft/google-mcp-suite/commit/ddf7c330fcee234292145c4129c83e2e15381ffd))

### Bug Fixes

* **auth:** keep a lock from another PID namespace until it ages out ([2ee07c4](https://github.com/simiancraft/google-mcp-suite/commit/2ee07c4c777027e32def03e76dc32a7bc65de627))
* **auth:** prefill a pinned label's address and refuse another before consent ([2f55f4b](https://github.com/simiancraft/google-mcp-suite/commit/2f55f4b34fa54a4d819cf3380e398fdbce922dd9))
* **auth:** refuse a consent that returns no refresh token ([c96e486](https://github.com/simiancraft/google-mcp-suite/commit/c96e486e461526a0bf619e9cf12b44f5a8ea094b))
* **auth:** replace token files atomically ([5cc884d](https://github.com/simiancraft/google-mcp-suite/commit/5cc884d80ead4d41287ae88309157c32efefc8f7))
* **auth:** send the token to revoke in a POST body ([fc7b839](https://github.com/simiancraft/google-mcp-suite/commit/fc7b839288fdb1527a351e79ee0ac06af7730590))
* **host:** answer malformed request targets with 400 or 404, not 500 ([040a11b](https://github.com/simiancraft/google-mcp-suite/commit/040a11bc595f06731e98837107905281067db1b4))
* **host:** close an account's live sessions after setup saves its token ([a8b5013](https://github.com/simiancraft/google-mcp-suite/commit/a8b5013c838ef02181f3e40d278b420fb2cd4004))
* **host:** close an oversized setup form's connection after the 413 ([2912a26](https://github.com/simiancraft/google-mcp-suite/commit/2912a2633fff5966a82e9c9bc1dbb2925b178a2f))
* **host:** compare the bearer token by digest ([be469bf](https://github.com/simiancraft/google-mcp-suite/commit/be469bfbe202af3814faae7d5526b474ed7d938b))
* **host:** refuse GOOGLE_MCP_TOKEN and an empty bearer token ([225a440](https://github.com/simiancraft/google-mcp-suite/commit/225a440add25c6a386e80028db73c7c25b089605))
* **lib:** keep file text out of JSON parse errors ([4df59df](https://github.com/simiancraft/google-mcp-suite/commit/4df59df61f1faa0cb919dfe170af52b94dae29a3))

### Refactoring

* **auth:** move the refresh-token countdown from doctor to auth ([4d9a786](https://github.com/simiancraft/google-mcp-suite/commit/4d9a7865ed9edb010df45bfeca6e7ac31dccbff1))
* **auth:** split the consent flow into start and complete ([6b743be](https://github.com/simiancraft/google-mcp-suite/commit/6b743be9c04638d3901603ecddc200ecd9390689))
* **serve:** remove the transport superseded by google-mcp-host ([170a628](https://github.com/simiancraft/google-mcp-suite/commit/170a6288421582d1895df6451c3ba9d20d9389a3))

### Documentation

* **adopting:** describe how consent holds an account to its pin ([88e4ff0](https://github.com/simiancraft/google-mcp-suite/commit/88e4ff08f2109c9d1eec365d53eda5b233b296e4))
* document browser setup and the Docker image ([2fa1779](https://github.com/simiancraft/google-mcp-suite/commit/2fa1779c2e0fc9e54eea09232ac11255bfce30e3))

## [1.91.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.90.1...v1.91.0) (2026-12-19)

### Features

* **chat:** list and search messages ([ebf60f6](https://github.com/simiancraft/google-mcp-suite/commit/ebf60f647608e85d8961c56e25e526e2c3b75512))

## [1.90.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.90.0...v1.90.1) (2026-12-19)

### Bug Fixes

* **auth:** match file paths against every identity in the config directory ([9a0c405](https://github.com/simiancraft/google-mcp-suite/commit/9a0c40575dce61634894d2b9a0cc071221ca9958))
* **auth:** require GOOGLE_MCP_FILES_DIR to be a directory ([4845bce](https://github.com/simiancraft/google-mcp-suite/commit/4845bce168ad5890c9a71a784f185a7bc90d2fc7))
* **auth:** resolve dangling symlinks before checking file paths ([6fc20c8](https://github.com/simiancraft/google-mcp-suite/commit/6fc20c882e8b17a9c385562d0d1ea3df229e3959))
* **gmail:** refuse attachment paths inside the config directory ([f5eaf04](https://github.com/simiancraft/google-mcp-suite/commit/f5eaf048a5239b028dd319a39af9c70a1c0aa600))

## [1.90.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.89.0...v1.90.0) (2026-12-19)

### Features

* **slides:** add presentation and page content reads ([310eaad](https://github.com/simiancraft/google-mcp-suite/commit/310eaad9ec9f440d675be66ae83a056a2dbd7a63))

## [1.89.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.88.2...v1.89.0) (2026-12-19)

### Features

* **sheets:** merge tool and method registries and pin both counts ([3b57d85](https://github.com/simiancraft/google-mcp-suite/commit/3b57d85f99cfaedaab8b966d6aceb6a65a4d7163))

## [1.88.2](https://github.com/simiancraft/google-mcp-suite/compare/v1.88.1...v1.88.2) (2026-12-18)

### Bug Fixes

* **calendar:** preserve untouched event data in GA updates ([e817eb0](https://github.com/simiancraft/google-mcp-suite/commit/e817eb022ef87096fa4ff2ff6cf529bce1889db4))

## [1.88.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.88.0...v1.88.1) (2026-12-18)

### Bug Fixes

* **gmail:** hydrate search_threads views and retire thread snippets ([10465e0](https://github.com/simiancraft/google-mcp-suite/commit/10465e0d4a60704b5db7de4855e06bf2281031c0))

## [1.88.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.87.0...v1.88.0) (2026-12-18)

### Features

* **tasks:** create and rename task lists ([55a5e51](https://github.com/simiancraft/google-mcp-suite/commit/55a5e5123423483c4fdc9a0b1f0ebbbe96d13458))
* **tasks:** list task lists with REST IDs and pagination ([5f563ed](https://github.com/simiancraft/google-mcp-suite/commit/5f563ed1372280c90d75417d821eefc375959ea9))

## [1.87.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.86.1...v1.87.0) (2026-12-18)

### Features

* **photos:** create Picker sessions and check selection readiness ([4992f88](https://github.com/simiancraft/google-mcp-suite/commit/4992f88fa52586e5381f14f845c0deca2b4533e3))

## [1.86.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.86.0...v1.86.1) (2026-12-18)

### Documentation

* **tasks:** document full replacement risks and PATCH alternatives ([d779182](https://github.com/simiancraft/google-mcp-suite/commit/d7791821a6f0487ca8c02f4962f61ec64971cd08))

## [1.86.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.85.0...v1.86.0) (2026-12-18)

### Features

* **gmail:** replace draft attachments and filter inline images ([c04ec4c](https://github.com/simiancraft/google-mcp-suite/commit/c04ec4c78f20a512400d1c4cfe80ee44def7bb1b))

### Bug Fixes

* **drive:** align file discovery and metadata selection with GA ([f7562c3](https://github.com/simiancraft/google-mcp-suite/commit/f7562c34c639967fa7a060fc2bd7122fa40993d4))

## [1.85.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.84.0...v1.85.0) (2026-12-18)

### Features

* **chat:** bootstrap the Chat client and declare user OAuth scopes ([77b5892](https://github.com/simiancraft/google-mcp-suite/commit/77b5892ba615deeba5856a681f8eb30b70c2eaea))

## [1.84.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.83.0...v1.84.0) (2026-12-18)

### Features

* **drive:** support pregenerated IDs and file creation options ([7f7084c](https://github.com/simiancraft/google-mcp-suite/commit/7f7084c7f26192656dd831ec30b07efc96319f92))

## [1.83.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.82.1...v1.83.0) (2026-12-18)

### Features

* **calendar:** support GA event creation inputs ([3e6b94c](https://github.com/simiancraft/google-mcp-suite/commit/3e6b94cf45ae2ae9839bd06f69e62e9ddf273b92))

### Bug Fixes

* **calendar:** default birthday events to private and free ([b737007](https://github.com/simiancraft/google-mcp-suite/commit/b7370075c2c8b83971c80c51c595b2dd40742b8e))

## [1.82.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.82.0...v1.82.1) (2026-12-18)

### Bug Fixes

* **gmail:** align get_thread formats and thread responses ([20d883f](https://github.com/simiancraft/google-mcp-suite/commit/20d883fb4b7dcfc90050b7c58cc5d3ebc9e5659c))

## [1.82.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.81.0...v1.82.0) (2026-12-18)

### Features

* **docs:** read, insert, and update dropdown chips ([8712e0d](https://github.com/simiancraft/google-mcp-suite/commit/8712e0d1efe166e347d961cc86ff3b949bbeb08c))

### Documentation

* **docs:** correct the README REST method count ([1cc1910](https://github.com/simiancraft/google-mcp-suite/commit/1cc1910b0ca12789294efd638475749bd853eae6))

## [1.81.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.80.0...v1.81.0) (2026-12-18)

### Features

* **photos:** bootstrap the account-bound Picker service ([dc64f3c](https://github.com/simiancraft/google-mcp-suite/commit/dc64f3c10de755e559ef96adf7ecb49f45aa0535))

## [1.80.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.79.0...v1.80.0) (2026-12-18)

### Features

* **docs:** read comment threads and anchor ranges across tabs ([402e3e5](https://github.com/simiancraft/google-mcp-suite/commit/402e3e55112d63a40705d68192c438dce83bc2a2))

## [1.79.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.78.0...v1.79.0) (2026-12-18)

### Features

* **docs:** reply to threads, edit posts, and delete individual replies ([ae3aa46](https://github.com/simiancraft/google-mcp-suite/commit/ae3aa46fb76c9a591b7ef1be9c32f7c3d175d8dd))

## [1.78.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.77.0...v1.78.0) (2026-12-18)

### Features

* **docs:** expose inline and positioned objects with paragraph references ([01d7f23](https://github.com/simiancraft/google-mcp-suite/commit/01d7f23144cf883714296b5deb68367350ef6b7b))

## [1.77.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.76.1...v1.77.0) (2026-12-18)

### Features

* **tasks:** scaffold the tasks service skeleton ([2876139](https://github.com/simiancraft/google-mcp-suite/commit/28761392bfd53d8683ef6b7172639cc2c8ab62c3))

### Documentation

* **tasks:** add the tasks service plan ([dd69562](https://github.com/simiancraft/google-mcp-suite/commit/dd6956206f0cffa19058be984d934a9651a7abed))

## [1.76.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.76.0...v1.76.1) (2026-12-18)

### Documentation

* **docs:** correct section padding guidance and explain style updates ([fdd588c](https://github.com/simiancraft/google-mcp-suite/commit/fdd588c7cf6e42f4e4ce3bffd5f4b2f231a9ae0c))

## [1.76.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.75.0...v1.76.0) (2026-12-18)

### Features

* **gmail:** stage GA update_draft for plain text and HTML replacements ([245e55e](https://github.com/simiancraft/google-mcp-suite/commit/245e55e986ae6b40f3d45a29f12e4c64c8a6c3c8))

## [1.75.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.74.0...v1.75.0) (2026-12-18)

### Features

* **docs:** support section numbering, orientation, and first-page headers and footers ([dbd601b](https://github.com/simiancraft/google-mcp-suite/commit/dbd601b166c6944ab78744b2f7bb3556a3604b01))

## [1.74.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.73.0...v1.74.0) (2026-12-18)

### Features

* **drive:** support blob revision selection in download_file_content ([e9ac66a](https://github.com/simiancraft/google-mcp-suite/commit/e9ac66a0be5b35eec23e215282bd58ef5478f9c0))

## [1.73.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.72.1...v1.73.0) (2026-12-18)

### Features

* **drive:** add GA list_file_revisions ([a212e4d](https://github.com/simiancraft/google-mcp-suite/commit/a212e4d65475ed206509fef56c9bb53853b58ec9))

## [1.72.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.72.0...v1.72.1) (2026-12-18)

### Documentation

* **drive:** explain why request_access is omitted ([230b35a](https://github.com/simiancraft/google-mcp-suite/commit/230b35accb88525a9602601ad24ffdf0cb563190))
* **drive:** keep request_access rationale separate from tool counts ([476cff5](https://github.com/simiancraft/google-mcp-suite/commit/476cff5e2e2fefe1f69e7276e8b51f99e84efc93))

## [1.72.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.71.0...v1.72.0) (2026-12-18)

### Features

* **gmail:** add tools to mark and unmark individual messages as spam ([50e8918](https://github.com/simiancraft/google-mcp-suite/commit/50e89185b310195077ca8fe9884249b26160080f))

## [1.71.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.70.0...v1.71.0) (2026-12-18)

### Features

* **gmail:** add sensitive label tools for messages and threads ([807ee4c](https://github.com/simiancraft/google-mcp-suite/commit/807ee4c7f00266675908388c07c4c068b1add6df))

### Documentation

* **gmail:** point coverage at the MCP tool index ([ab0e61c](https://github.com/simiancraft/google-mcp-suite/commit/ab0e61c5ff554d4f9dee5dc0520f0c460ccb6adf))

## [1.70.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.69.1...v1.70.0) (2026-12-18)

### Features

* **calendar:** support GA event type filters in list_events ([5fd6777](https://github.com/simiancraft/google-mcp-suite/commit/5fd677747993a9eb786d9781e4502c5dcd8970d0))

## [1.69.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.69.0...v1.69.1) (2026-12-18)

### Bug Fixes

* **gmail:** align draft output and listing views with GA ([1007bfd](https://github.com/simiancraft/google-mcp-suite/commit/1007bfdd75b7bb8ad9041a2fc0921556a1832194))

## [1.69.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.68.0...v1.69.0) (2026-12-18)

### Features

* **docs:** insert anchored comments and report comment update state ([33b8e2f](https://github.com/simiancraft/google-mcp-suite/commit/33b8e2f6b417e14ee84bedb6187d3d7688eef68a))

### Bug Fixes

* **docs:** use the shared tab-aware range for anchored comments ([ebc0178](https://github.com/simiancraft/google-mcp-suite/commit/ebc017816999644748fbf3c89ee5a1fc2eb17f9a))

## [1.68.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.67.0...v1.68.0) (2026-12-18)

### Features

* **docs:** target ranges and insertion locations by tab ([45275a4](https://github.com/simiancraft/google-mcp-suite/commit/45275a402185fb637e3814ddc0461d4474a5af68))

## [1.67.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.66.0...v1.67.0) (2026-12-18)

### Features

* **docs:** read document, named, paragraph, and text run styles ([ee65d84](https://github.com/simiancraft/google-mcp-suite/commit/ee65d842fbc706e56fd65ad086a7d78d42b7dcac))

## [1.66.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.65.1...v1.66.0) (2026-12-18)

### Features

* **gmail:** implement and register the forward MCP tool ([2cdf8e6](https://github.com/simiancraft/google-mcp-suite/commit/2cdf8e62f0fc8f1b4e2d75c2233eb8f40fdeeb4d))

## [1.65.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.65.0...v1.65.1) (2026-12-18)

### Documentation

* **chat:** add the chat service plan ([0cc598d](https://github.com/simiancraft/google-mcp-suite/commit/0cc598d429e09855e18c4814bea4b032c8c1b674))
* **chat:** fix the Chat API configuration link ([8181081](https://github.com/simiancraft/google-mcp-suite/commit/81810812288eab0577eaa6353c4330c6ed0b3a39))

## [1.65.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.64.0...v1.65.0) (2026-12-18)

### Features

* **gmail:** stage GA get_message with messageFormat ([4c2b41a](https://github.com/simiancraft/google-mcp-suite/commit/4c2b41a5731b0afe541cf29190f11de01ee17667))

### Bug Fixes

* **gmail:** exclude attachment contents from get_message bodies ([8735761](https://github.com/simiancraft/google-mcp-suite/commit/8735761812fb2df02b7b0fec787d182ed99192a4))
* **gmail:** reject remotely stored MIME parts in RAW get_message ([a8a53ec](https://github.com/simiancraft/google-mcp-suite/commit/a8a53ec4125676a5f01bfc73739b39a290962728))

## [1.64.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.63.0...v1.64.0) (2026-12-18)

### Features

* **gmail:** stage GA get_draft with message format selection ([09aa240](https://github.com/simiancraft/google-mcp-suite/commit/09aa24068de1069768cd49824d9889b38a815e43))

### Bug Fixes

* **gmail:** exclude attachment subtrees from get_draft bodies ([2a1e646](https://github.com/simiancraft/google-mcp-suite/commit/2a1e6461068c4d9ff670a48a4896e443e381037f))

## [1.63.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.62.0...v1.63.0) (2026-12-18)

### Features

* **drive:** add copy_file_with_comments for unresolved comments ([ab32e8a](https://github.com/simiancraft/google-mcp-suite/commit/ab32e8a75127f8cc44d00878be7bbc15a7a88be5))

## [1.62.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.61.3...v1.62.0) (2026-12-18)

### Features

* **slides:** scaffold the authenticated Slides service ([282fff6](https://github.com/simiancraft/google-mcp-suite/commit/282fff676ebf576e7b07431175b63e1e889897f9))

### Documentation

* **slides:** add the slides service plan ([bc41909](https://github.com/simiancraft/google-mcp-suite/commit/bc419097af2c6a18c7c40b39af3ea1f01e29b44a))

## [1.61.3](https://github.com/simiancraft/google-mcp-suite/compare/v1.61.2...v1.61.3) (2026-12-18)

### Bug Fixes

* **drive:** align get_file_permissions with GA permission fields ([7a14a37](https://github.com/simiancraft/google-mcp-suite/commit/7a14a37861bc609a7662c3bd403dae6ffec84bbb))

## [1.61.2](https://github.com/simiancraft/google-mcp-suite/compare/v1.61.1...v1.61.2) (2026-12-18)

### Bug Fixes

* **drive:** align read_file_content with GA comments and metadata ([1f87ed9](https://github.com/simiancraft/google-mcp-suite/commit/1f87ed9bdd2483ca6064b2f6ee458c0410c31b0e))
* **drive:** treat comments with an omitted resolved flag as open ([3f2624f](https://github.com/simiancraft/google-mcp-suite/commit/3f2624fe609f50e2610d6d34cfe1ec81780bc075))

## [1.61.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.61.0...v1.61.1) (2026-12-18)

### Bug Fixes

* **drive:** align File field descriptions with the GA reference ([f94de27](https://github.com/simiancraft/google-mcp-suite/commit/f94de2746e84bd18d3b753893cb25095cc6b6950))
* **drive:** align the shared File projection with GA ([50afa8b](https://github.com/simiancraft/google-mcp-suite/commit/50afa8b1ebab2c84d0e730ce5531261ec58df820))

## [1.61.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.60.0...v1.61.0) (2026-12-18)

### Features

* **drive:** add comment replies and thread resolution tools ([2760248](https://github.com/simiancraft/google-mcp-suite/commit/27602486570acf55cddd9a88bd35235222170b27))

## [1.60.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.59.0...v1.60.0) (2026-12-18)

### Features

* **drive:** add upload_file_revision for existing blobs ([356a57a](https://github.com/simiancraft/google-mcp-suite/commit/356a57a21a54751f3e472c6bb8f8584e12c04aac))

### Bug Fixes

* **drive:** refuse unenforceable etag preconditions on revision uploads ([e134fd1](https://github.com/simiancraft/google-mcp-suite/commit/e134fd139f9b54a7071562248839cf1abffcd07e))

## [1.59.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.58.0...v1.59.0) (2026-12-18)

### Features

* **drive:** stage the GA update_file contract ([eb449af](https://github.com/simiancraft/google-mcp-suite/commit/eb449afe79f3198f51c228b4126c39af1563f476))

## [1.58.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.57.0...v1.58.0) (2026-12-18)

### Features

* **gmail:** add update_message_labels for atomic label changes ([b2e6b08](https://github.com/simiancraft/google-mcp-suite/commit/b2e6b08e8689a08fa8ee46d74a68d9d8f6489ecf))

## [1.57.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.56.0...v1.57.0) (2026-12-18)

### Features

* **gmail:** add tools to mark and unmark threads as spam ([be3455a](https://github.com/simiancraft/google-mcp-suite/commit/be3455a22f586d8458b8b34ffa25afc20df4f0f3))

## [1.56.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.55.1...v1.56.0) (2026-12-18)

### Features

* **gmail:** add the reply tool for threaded messages ([bb1bad7](https://github.com/simiancraft/google-mcp-suite/commit/bb1bad7e38331e30ecd3c5abe662c235cd93f75a))

## [1.55.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.55.0...v1.55.1) (2026-12-18)

### Documentation

* **calendar:** define and test suggest_time refusal on partial availability ([30b7565](https://github.com/simiancraft/google-mcp-suite/commit/30b75650881409178592348448f0a0ce68d55f6e))

## [1.55.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.54.1...v1.55.0) (2026-12-18)

### Features

* **calendar:** project GA event fields across all ten consumers ([cfbb3ef](https://github.com/simiancraft/google-mcp-suite/commit/cfbb3ef8e3578ab2ee8c66032e1dbcd6944bcc6e))

## [1.54.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.54.0...v1.54.1) (2026-12-18)

### Bug Fixes

* **gmail:** return empty results for label and unlabel operations ([681d150](https://github.com/simiancraft/google-mcp-suite/commit/681d150cde4312fbdf4a8b480a180c14512e49ea))

## [1.54.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.53.0...v1.54.0) (2026-12-18)

### Features

* **gmail:** project GA message metadata and attachment details ([c82ed91](https://github.com/simiancraft/google-mcp-suite/commit/c82ed91da2d80920c71845e885798efe771725a7))

## [1.53.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.52.0...v1.53.0) (2026-12-18)

### Features

* **docs:** expose dropdown definitions and manage option sets ([a2dcd1c](https://github.com/simiancraft/google-mcp-suite/commit/a2dcd1c87903b3be212ebb49989ea0a68ac277b9))

## [1.52.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.51.0...v1.52.0) (2026-12-18)

### Features

* **docs:** support suggestion mode on curated edits ([d04ed88](https://github.com/simiancraft/google-mcp-suite/commit/d04ed884f4c846f37d25de38a296bdc4fa4dbde8))

## [1.51.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.50.0...v1.51.0) (2026-12-18)

### Features

* **docs:** read suggestion threads and posts by document ID ([e2811b9](https://github.com/simiancraft/google-mcp-suite/commit/e2811b9264540ba84460f66c60f28859a905c69b))

## [1.50.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.49.0...v1.50.0) (2026-12-18)

### Features

* **docs:** report per-request suggestion outcomes in batch receipts ([7996e17](https://github.com/simiancraft/google-mcp-suite/commit/7996e17bd4654fa06ba789b58064488fb927a0f2))

## [1.49.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.48.0...v1.49.0) (2026-12-18)

### Features

* **sheets:** add comment and reply mutations ([e75d3c3](https://github.com/simiancraft/google-mcp-suite/commit/e75d3c314c4bc57446b7e4467f0c43d3a7a615ca))

## [1.48.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.47.1...v1.48.0) (2026-12-18)

### Features

* **sheets:** read comment threads and cell anchors on request ([5866787](https://github.com/simiancraft/google-mcp-suite/commit/5866787bc7c0be98fabc4148d8c4521d405c93d2))

## [1.47.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.47.0...v1.47.1) (2026-12-18)

### Documentation

* **photos:** add the Photos service plan ([68ba074](https://github.com/simiancraft/google-mcp-suite/commit/68ba0742aa0e8c1ce0b835adce45ee439b80bfc6))

## [1.47.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.46.1...v1.47.0) (2026-12-18)

### Features

* **docs:** expose read_doc with optional Drive comments ([e821994](https://github.com/simiancraft/google-mcp-suite/commit/e8219944bfc65782670bde78cf89c62b68920a35))

## [1.46.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.46.0...v1.46.1) (2026-12-18)

### Documentation

* **sheets:** define GA wire migration and compare tool annotations ([c8d96fd](https://github.com/simiancraft/google-mcp-suite/commit/c8d96fde1e49250ff79c4fa87c0255b04caa5a4b))

## [1.46.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.45.0...v1.46.0) (2026-12-18)

### Features

* **docs:** read indexed content across the document tab hierarchy ([0583b48](https://github.com/simiancraft/google-mcp-suite/commit/0583b4820b5102bda740eb2bc8842bb9fc1d32e5))

## [1.45.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.44.1...v1.45.0) (2026-12-18)

### Features

* **gmail:** compose forwarded messages with optional plain and HTML comments ([81338b1](https://github.com/simiancraft/google-mcp-suite/commit/81338b1ab53257a2f8574583f58275210a4015db))

### Bug Fixes

* **gmail:** preserve plain forward comments when HTML is empty ([bf5fb6f](https://github.com/simiancraft/google-mcp-suite/commit/bf5fb6f3f8c9b1ab232a8d4ebe2e163b9d2d71e1))

## [1.44.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.44.0...v1.44.1) (2026-12-18)

### Refactoring

* **gmail:** stage GA trash and restore tools for messages and threads ([f5ccaa0](https://github.com/simiancraft/google-mcp-suite/commit/f5ccaa0f6591eef10e2ac18db178a9e39dda6c14))

## [1.44.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.43.1...v1.44.0) (2026-12-18)

### Features

* **gmail:** stage GA update_label display and visibility settings ([3b6404b](https://github.com/simiancraft/google-mcp-suite/commit/3b6404bccf9a21948f3f1e05c3e1cdb0e547fb2a))

## [1.43.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.43.0...v1.43.1) (2026-12-18)

### Bug Fixes

* **gmail:** classify MIME parts by disposition to prevent duplicate files ([61d23cb](https://github.com/simiancraft/google-mcp-suite/commit/61d23cbaa5d68de76b1daa510b003978f99b9f88))
* **gmail:** skip profile reads for unsigned thread replies and check image sources ([499cb8e](https://github.com/simiancraft/google-mcp-suite/commit/499cb8ee5e1fec94bdba5723bf9e97ee8a0c8497))

### Refactoring

* **gmail:** stage GA send_message for the joint tool switch ([bf79546](https://github.com/simiancraft/google-mcp-suite/commit/bf7954656921fbe7464a8ddad73ec1d490f7a713)), references [#303](https://github.com/simiancraft/google-mcp-suite/issues/303)

## [1.43.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.42.0...v1.43.0) (2026-12-18)

### Features

* **gmail:** stage GA filter creation and paged listing ([1b162eb](https://github.com/simiancraft/google-mcp-suite/commit/1b162eb9928a3f7c26e3859c4bd28aceaecd4af3))

## [1.42.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.41.0...v1.42.0) (2026-12-18)

### Features

* **docs:** honor revision preconditions on curated edits ([a5fca5b](https://github.com/simiancraft/google-mcp-suite/commit/a5fca5b2ad3c8119b0f33adc7bfae3b944bfdf5b))

### Documentation

* **docs:** keep merged edit guidance scoped to revision controls ([7bb8f58](https://github.com/simiancraft/google-mcp-suite/commit/7bb8f58fa9b3c5cc34112f44909a329c6d1f0ead))

## [1.41.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.40.0...v1.41.0) (2026-12-18)

### Features

* **docs:** support request-level tab selectors on eight writes ([005286e](https://github.com/simiancraft/google-mcp-suite/commit/005286eb70da5347595c701d9f6abf40201120bc))

### Documentation

* **docs:** limit write guidance to request-level tab selectors ([27d3baa](https://github.com/simiancraft/google-mcp-suite/commit/27d3baaa91f958329a30df8ad7e47d4be10602d0))
* **docs:** restore original table instruction wrapping ([031b44f](https://github.com/simiancraft/google-mcp-suite/commit/031b44f8cc312a5f5a3ddb68b17c834595c6d42f))

## [1.40.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.39.0...v1.40.0) (2026-12-18)

### Features

* **docs:** add insert_date for indexed and appended date elements ([fcad47e](https://github.com/simiancraft/google-mcp-suite/commit/fcad47ed197495be99d1f9927948094a3a5eab93))

## [1.39.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.38.0...v1.39.0) (2026-12-18)

### Features

* **calendar:** import a private event copy by iCalUID ([211df38](https://github.com/simiancraft/google-mcp-suite/commit/211df3828322fd74615a3022c887d4a162172c5d))

### Documentation

* **calendar:** limit merged guidance to event import ([b3d4694](https://github.com/simiancraft/google-mcp-suite/commit/b3d46948a6a3cc59ca36d2218084244e30525936))

## [1.38.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.37.0...v1.38.0) (2026-12-18)

### Features

* **docs:** support suggestionsViewMode in get_document ([8469a2d](https://github.com/simiancraft/google-mcp-suite/commit/8469a2d5ca7ef7022f7b51abc75085b44f758db8))

## [1.37.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.36.0...v1.37.0) (2026-12-18)

### Features

* **docs:** add methods to create, update, and delete tabs ([5a5cfa4](https://github.com/simiancraft/google-mcp-suite/commit/5a5cfa459cf8bf75c3be578dab5f2d64bceb7c81))

## [1.36.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.35.0...v1.36.0) (2026-12-18)

### Features

* **docs:** insert tables in header and footer segments ([c3cc6d7](https://github.com/simiancraft/google-mcp-suite/commit/c3cc6d7926a1ee7494de30950df09c2c2dfca62a))

## [1.35.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.34.0...v1.35.0) (2026-12-18)

### Features

* **docs:** allow regex matching in replace_all_text ([50fd8f7](https://github.com/simiancraft/google-mcp-suite/commit/50fd8f792a7661916a935288692e5c52b78e4564))

## [1.34.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.33.0...v1.34.0) (2026-12-18)

### Features

* **docs:** insert person and rich-link smart chips ([97093eb](https://github.com/simiancraft/google-mcp-suite/commit/97093eb113f65109c0a7e14ef51fd76c062705e2))

## [1.33.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.32.0...v1.33.0) (2026-12-18)

### Features

* **docs:** reset selected text, paragraph, and table cell styles ([57af71b](https://github.com/simiancraft/google-mcp-suite/commit/57af71b285936a18a1eed2c7af5ee2199fa48cb8))

## [1.32.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.31.0...v1.32.0) (2026-12-18)

### Features

* **docs:** update named styles with a derived field mask ([443c89d](https://github.com/simiancraft/google-mcp-suite/commit/443c89d0d76b631002d38fbc21a7544043c868a7))

## [1.31.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.30.0...v1.31.0) (2026-12-18)

### Features

* **calendar:** resume settings reads with syncToken ([cab8a22](https://github.com/simiancraft/google-mcp-suite/commit/cab8a22b8ca85d68f09f8f9929eeeb8b17070bd8))

## [1.30.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.29.1...v1.30.0) (2026-12-18)

### Features

* **calendar:** add list_calendar_entries for the per-user calendar view ([9eff951](https://github.com/simiancraft/google-mcp-suite/commit/9eff951708e2ecaeda57006dc4c5a2407fbb6423))

## [1.29.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.29.0...v1.29.1) (2026-12-18)

### Documentation

* exempt generated merge subjects from Conventional Commits ([ec3de2a](https://github.com/simiancraft/google-mcp-suite/commit/ec3de2a24519787930f38c22f9f159b8a6585503))

## [1.29.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.28.0...v1.29.0) (2026-12-18)

### Features

* **calendar:** expose working hours on primary Workspace calendars ([3092ccd](https://github.com/simiancraft/google-mcp-suite/commit/3092ccd143afb31dc3c25c155fcfd50187a429a7))

## [1.28.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.27.0...v1.28.0) (2026-12-18)

### Features

* **gmail:** upload local RFC 822 files for insert and import ([21db6e3](https://github.com/simiancraft/google-mcp-suite/commit/21db6e39c92db2f3fee9b2bf478c347fb0c8b368))

## [1.27.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.26.0...v1.27.0) (2026-12-18)

### Features

* **sheets:** project drawings and embedded images in spreadsheet reads ([9eb5dc9](https://github.com/simiancraft/google-mcp-suite/commit/9eb5dc9c5c59210c26d94a094609c52fddfcd961))

### Documentation

* **sheets:** explain how to discover drawing and embedded image IDs ([a709e43](https://github.com/simiancraft/google-mcp-suite/commit/a709e4391681ba1be515f361cb16f50978489e1c))

## [1.26.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.25.5...v1.26.0) (2026-12-18)

### Features

* **calendar:** add custom event labels ([1470bf0](https://github.com/simiancraft/google-mcp-suite/commit/1470bf011b1124cd3b6e0c5d4901e0865dc6a4d7))

## [1.25.5](https://github.com/simiancraft/google-mcp-suite/compare/v1.25.4...v1.25.5) (2026-12-18)

### Documentation

* correct Docs and Sheets toolset comments and restore the suite goal ([ba7058e](https://github.com/simiancraft/google-mcp-suite/commit/ba7058e20a176c3b0b35c61d8d573b9650ebb0a4))
* record GA toolsets and explain Gmail and Calendar REST omissions ([c5917b6](https://github.com/simiancraft/google-mcp-suite/commit/c5917b6ad40a28d198f28f1effe2d94bb46c8f60))

## [1.25.4](https://github.com/simiancraft/google-mcp-suite/compare/v1.25.3...v1.25.4) (2026-12-18)

### Documentation

* explain the Workspace MCP requirement and REST quota limits ([2ea3d8c](https://github.com/simiancraft/google-mcp-suite/commit/2ea3d8c31d9d030b8b46fcd5a75b4279f562d3a0))

## [1.25.3](https://github.com/simiancraft/google-mcp-suite/compare/v1.25.2...v1.25.3) (2026-12-18)

### Bug Fixes

* **doctor:** use reported refresh lifetimes and detect rejected grants ([b73d670](https://github.com/simiancraft/google-mcp-suite/commit/b73d670a7ac84fbf9ef9707eb0e1bbd951489e55))

## [1.25.2](https://github.com/simiancraft/google-mcp-suite/compare/v1.25.1...v1.25.2) (2026-12-18)

### Bug Fixes

* **gmail:** preserve thread and reply headers when updating drafts ([1f0b162](https://github.com/simiancraft/google-mcp-suite/commit/1f0b162518c91f61421fd4b01d0dc3e3b78ac49c))

## [1.25.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.25.0...v1.25.1) (2026-12-18)

## [1.25.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.24.0...v1.25.0) (2026-12-18)

### Features

* **gmail:** add history, profile, message import, S/MIME, and CSE methods ([8b43b29](https://github.com/simiancraft/google-mcp-suite/commit/8b43b29a086653d4541e88b139f7862f3be6ec1c))

### Bug Fixes

* **gmail:** cite the media-upload deferral in the insert/import cap ([6299abf](https://github.com/simiancraft/google-mcp-suite/commit/6299abf213572a0f8f5e283d62f4286d0262e1e1)), closes [#137](https://github.com/simiancraft/google-mcp-suite/issues/137)
* **gmail:** qualify the S/MIME configuration id as smimeInfoId ([06abc7a](https://github.com/simiancraft/google-mcp-suite/commit/06abc7aa1dde9517ea6aec41c4374f86d4bef0f1))
* **gmail:** rename insert_smime_info to add_smime_info ([95bcd81](https://github.com/simiancraft/google-mcp-suite/commit/95bcd8150bcff333bd1a4195793f075e28dac7be))
* **gmail:** rename patch_cse_identity to update_cse_identity ([5591d11](https://github.com/simiancraft/google-mcp-suite/commit/5591d11843ded2d48d7a9afd3f17c499ae4e79c5))

### Refactoring

* **gmail:** group the method registry by REST resource ([bcf4446](https://github.com/simiancraft/google-mcp-suite/commit/bcf4446a0f6999a5ce945fa6eec5028de1f8bb0b))
* **gmail:** share the base64url field and the raw-message cap ([564cdd0](https://github.com/simiancraft/google-mcp-suite/commit/564cdd0300c17bbfc3f60a4f7466e848e4e37796))

### Documentation

* **auth:** name the S/MIME and CSE uses of settings.basic ([c5bb104](https://github.com/simiancraft/google-mcp-suite/commit/c5bb10420784a3d529f598774c6f243e770102bd))
* **gmail:** argue insert_message's REST verb at its definition ([77b4fe9](https://github.com/simiancraft/google-mcp-suite/commit/77b4fe9032ad098a1b0580e279203bf391a30cd4))
* **gmail:** defer users.watch and users.stop to issue [#136](https://github.com/simiancraft/google-mcp-suite/issues/136) ([9f3cd3c](https://github.com/simiancraft/google-mcp-suite/commit/9f3cd3c5c8a563cd5caa4223cd1f3b62a8e9cfaf))
* **gmail:** drop the Workspace edition lists from the served instructions ([58e8b05](https://github.com/simiancraft/google-mcp-suite/commit/58e8b0508444c75c09cacf5f2d371ed705ae3671))
* **gmail:** name REST's cseEmailAddress where the CSE identity input renames it ([d086344](https://github.com/simiancraft/google-mcp-suite/commit/d086344a8d2f010508c59f01a2770be6a8224a0a))
* **gmail:** source SmimeInfo TSDoc from the guides glossary ([95f64e3](https://github.com/simiancraft/google-mcp-suite/commit/95f64e3847caf2d8a9299b170e91a322782a200d))
* **gmail:** state each method's internalDateSource default ([c9e4c5e](https://github.com/simiancraft/google-mcp-suite/commit/c9e4c5e471f5939c7a8a74a26eeb9d49cf478912))

## [1.24.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.23.0...v1.24.0) (2026-12-18)

### Features

* **gmail:** add send-as and forwarding-address methods ([22d3217](https://github.com/simiancraft/google-mcp-suite/commit/22d32170660e10acc163adad742f6a150828bc04))

### Bug Fixes

* **gmail:** drop the send-as PUT and name the patch update_send_as ([cf27aff](https://github.com/simiancraft/google-mcp-suite/commit/cf27aff54b758748f489edcd78704cf1cf8501c1))

### Documentation

* **auth:** name the send-as and forwarding-address uses of settings.basic ([d9d1f1c](https://github.com/simiancraft/google-mcp-suite/commit/d9d1f1c77e751a33b07ff935e5d29b458cbe6be5))
* **gmail:** list only REST methods in the never-offered table ([3a84b0e](https://github.com/simiancraft/google-mcp-suite/commit/3a84b0eda597f1dc641b888e3471606046262e67))
* **gmail:** source SendAs and ForwardingAddress TSDoc from the guides glossary ([d66fb52](https://github.com/simiancraft/google-mcp-suite/commit/d66fb52f97ee0e32ed9f564f2c180bc2d9360e66))
* write the REST-verb method-naming rules into EXTENDING ([5a9c8ed](https://github.com/simiancraft/google-mcp-suite/commit/5a9c8ed452e222f5e7d5d4cdf9d122b3b00faa6b))

## [1.23.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.22.1...v1.23.0) (2026-12-18)

### Features

* **gmail:** send compose through media upload and cap the encoded message ([1b796cb](https://github.com/simiancraft/google-mcp-suite/commit/1b796cb18a55c91d9334ab0f0a81e0d5d9f906ab))

### Bug Fixes

* **gmail:** stop retrying draft updates with a consumed upload body ([e064eb8](https://github.com/simiancraft/google-mcp-suite/commit/e064eb8e0572573faf3c1b64968aee09cce20a67))

### Refactoring

* **gmail:** remove buildRawMessage and the stale raw-field wording ([a11b220](https://github.com/simiancraft/google-mcp-suite/commit/a11b220389f1e59be437bab4182b6108b2bb9746))
* **lib:** check every byte cap through one shared assertWithinCap ([d722e34](https://github.com/simiancraft/google-mcp-suite/commit/d722e3447e9e5602b0d917fd297ec9898de32dd2))

### Documentation

* **gmail:** correct the attachments provenance against create_draft's page ([0296432](https://github.com/simiancraft/google-mcp-suite/commit/02964329e38e725e6ef016e8f767e265e3b16d47)), closes [#138](https://github.com/simiancraft/google-mcp-suite/issues/138)

## [1.22.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.22.0...v1.22.1) (2026-12-18)

### Bug Fixes

* **gmail:** derive an HTML alternative when compose gets body alone ([88caa74](https://github.com/simiancraft/google-mcp-suite/commit/88caa742b75bfbfe0dc307b03df9cf523554d2b4))
* **gmail:** keep plain-text whitespace in the derived HTML alternative ([4344a7e](https://github.com/simiancraft/google-mcp-suite/commit/4344a7e0554ce7c6bdf506946777b49eabd5051e))
* **gmail:** say to drop the read-back htmlBody when revising a draft ([ea336b2](https://github.com/simiancraft/google-mcp-suite/commit/ea336b25c4669a0bba412220fa6c1bfa26f8b2bf))
* **gmail:** send compose text parts quoted-printable ([523e2ef](https://github.com/simiancraft/google-mcp-suite/commit/523e2ef4a5ecc78d7c824d98d9e76766716d21fa))

### Documentation

* **gmail:** record the derived HTML alternative as a compose extension ([e24d6bd](https://github.com/simiancraft/google-mcp-suite/commit/e24d6bd41f3335ca0568802315be8c75e5d0c309))

## [1.22.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.21.7...v1.22.0) (2026-12-18)

### Features

* **gmail:** add account-settings methods ([7380d00](https://github.com/simiancraft/google-mcp-suite/commit/7380d007f346b63d1a27db583f7faeac817acb24))

### Bug Fixes

* **gmail:** drop unknown IMAP folder sizes at projection ([5839056](https://github.com/simiancraft/google-mcp-suite/commit/5839056f9f9f72022d26a8ee839de8ccad0e0ac4))
* **gmail:** mark update_imap and update_pop destructive ([94a2544](https://github.com/simiancraft/google-mcp-suite/commit/94a25446dad32eab1e339ef5906b17f8cb96ec4e))
* **gmail:** name account settings in the server description ([933f928](https://github.com/simiancraft/google-mcp-suite/commit/933f928605fb24c9f97782a872585795e29f89d4))

### Documentation

* **gmail:** argue update_vacation's hints at its definition ([a10e7d1](https://github.com/simiancraft/google-mcp-suite/commit/a10e7d15e2999b7f7bb678cfb53be7d67214738d))
* **gmail:** record the live round trips of the three settings updates ([f364a3c](https://github.com/simiancraft/google-mcp-suite/commit/f364a3cc4adc34d2c9c15525c64d95b61b13b45e))
* **gmail:** separate observed from assumed PUT semantics for settings ([89dfae2](https://github.com/simiancraft/google-mcp-suite/commit/89dfae227b5b34745502581ee2213b8508e61416))

## [1.21.7](https://github.com/simiancraft/google-mcp-suite/compare/v1.21.6...v1.21.7) (2026-12-18)

### Bug Fixes

* **auth:** fall back to a free callback port only for Desktop clients ([c138dcd](https://github.com/simiancraft/google-mcp-suite/commit/c138dcd250a09150cfe8610bd6733d4d66b8dabc))
* **auth:** keep waiting for the callback when the browser opener fails ([ea930e4](https://github.com/simiancraft/google-mcp-suite/commit/ea930e4801fd46c3eef4d95f7cd4063bfe982d0d))
* **auth:** let only one callback complete a consent flow ([f671091](https://github.com/simiancraft/google-mcp-suite/commit/f671091f9d85f1ac3d9f1bb42fa6160b1c2ab42e))
* **auth:** refuse a second consent flow while one is in progress ([d8a2578](https://github.com/simiancraft/google-mcp-suite/commit/d8a2578fe95c1d017c87345b694849545168b0da))
* **auth:** refuse port 0 for a web client before binding ([e5c749d](https://github.com/simiancraft/google-mcp-suite/commit/e5c749d86d436f6b615360581f51d617fe9a38f1))
* **doctor:** accept only plain decimal digits for --port ([91086ab](https://github.com/simiancraft/google-mcp-suite/commit/91086abc3c385bc538d80b6f7694f4f8e3f8b3d5))
* **doctor:** fall back to a free callback port and tell agents to run auth ([f945b5a](https://github.com/simiancraft/google-mcp-suite/commit/f945b5a8a39a2c03980027e0da3798a17a03f635))
* **doctor:** name accounts missing scopes as the next action ([a1caad1](https://github.com/simiancraft/google-mcp-suite/commit/a1caad1edf500a6247d928e102181e7a6a525a15))
* **doctor:** say a browser is being opened, not that it opened ([c65404e](https://github.com/simiancraft/google-mcp-suite/commit/c65404ee8f735d9e9edff711c9e250110fe9f085))
* **lib:** name the account in every stale-credentials recovery hint ([85c82f9](https://github.com/simiancraft/google-mcp-suite/commit/85c82f96c7fd1fbe95fa9a258f17c90d9dc565b7))

### Documentation

* keep one copy of the agent auth paragraph and link to it ([217f555](https://github.com/simiancraft/google-mcp-suite/commit/217f55559a8c083f48081a9f328a62e66fdeebd3))

## [1.21.6](https://github.com/simiancraft/google-mcp-suite/compare/v1.21.5...v1.21.6) (2026-12-14)

## [1.21.5](https://github.com/simiancraft/google-mcp-suite/compare/v1.21.4...v1.21.5) (2026-11-28)

## [1.21.4](https://github.com/simiancraft/google-mcp-suite/compare/v1.21.3...v1.21.4) (2026-11-16)

## [1.21.3](https://github.com/simiancraft/google-mcp-suite/compare/v1.21.2...v1.21.3) (2026-11-16)

## [1.21.2](https://github.com/simiancraft/google-mcp-suite/compare/v1.21.1...v1.21.2) (2026-09-23)

## [1.21.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.21.0...v1.21.1) (2026-09-19)

## [1.21.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.20.0...v1.21.0) (2026-09-17)

### Features

* **host:** serve every service and account over Streamable HTTP ([#106](https://github.com/simiancraft/google-mcp-suite/issues/106)) ([aa1208a](https://github.com/simiancraft/google-mcp-suite/commit/aa1208a1fcc95dbd79a566a275fe94c3a1e09ad0))

### Bug Fixes

* **host:** bind sessions to their route and guard startup and requests ([3db6e1e](https://github.com/simiancraft/google-mcp-suite/commit/3db6e1e82a932019e41c6b1d6c816f09a012ffbc))

### Refactoring

* **auth:** lift the account roster from doctor into auth ([6de7362](https://github.com/simiancraft/google-mcp-suite/commit/6de7362027708d9d2183fe8ca596de15882bd8c3))
* **lib:** split createServer() from the stdio runner; services export their definition ([3013444](https://github.com/simiancraft/google-mcp-suite/commit/3013444e505cc68df49a110eee18689a86378fe5))

### Documentation

* align the service recipe with service.ts and the roster move ([e278f55](https://github.com/simiancraft/google-mcp-suite/commit/e278f5550600615057e2736600182fbc6dbe02f2))
* **host:** correct the supervisor templates and the missing-token message ([890e729](https://github.com/simiancraft/google-mcp-suite/commit/890e729d0452ff3d2ec52232b6659715d5fe70ae))
* **host:** document sharing the host between agents ([fb3fe50](https://github.com/simiancraft/google-mcp-suite/commit/fb3fe5089ae68bdbf6efae7a11abb13c9c8972ca))
* **host:** record observed session close behavior per client ([4cdfd8b](https://github.com/simiancraft/google-mcp-suite/commit/4cdfd8b93cc808c33538713813fc12d4ff3c279a))

## [1.20.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.19.0...v1.20.0) (2026-09-01)

### Features

* **gmail:** add attachment support to compose operations ([#102](https://github.com/simiancraft/google-mcp-suite/issues/102)) ([a58adf1](https://github.com/simiancraft/google-mcp-suite/commit/a58adf1185d7d695aaa79d844e59f08dfb4e219f)), closes [#101](https://github.com/simiancraft/google-mcp-suite/issues/101) [#103](https://github.com/simiancraft/google-mcp-suite/issues/103)

## [1.19.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.18.1...v1.19.0) (2026-08-31)

### Features

* **docs:** curated batchUpdate expansion: formatting, tables, and document structure ([#99](https://github.com/simiancraft/google-mcp-suite/issues/99)) ([a1c7bbd](https://github.com/simiancraft/google-mcp-suite/commit/a1c7bbdf2f96451391dc4d7d17024b7bfbf33d04)), closes [#35](https://github.com/simiancraft/google-mcp-suite/issues/35) [#36](https://github.com/simiancraft/google-mcp-suite/issues/36)

## [1.18.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.18.0...v1.18.1) (2026-07-29)

### Bug Fixes

* **calendar:** finish the ACL role rollout and require the idempotent pin ([#93](https://github.com/simiancraft/google-mcp-suite/issues/93)) ([4bde0d5](https://github.com/simiancraft/google-mcp-suite/commit/4bde0d52b3cd76fd4b96bcfb6595da98a066f4c1)), closes [#88](https://github.com/simiancraft/google-mcp-suite/issues/88) [#19](https://github.com/simiancraft/google-mcp-suite/issues/19) [#96](https://github.com/simiancraft/google-mcp-suite/issues/96)

## [1.18.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.17.0...v1.18.0) (2026-07-29)

### Features

* **calendar:** add access control methods for calendar sharing ([#88](https://github.com/simiancraft/google-mcp-suite/issues/88)) ([fc07dce](https://github.com/simiancraft/google-mcp-suite/commit/fc07dcef2b4a27b81418feaec5cce68a27f5bd4d)), closes [#19](https://github.com/simiancraft/google-mcp-suite/issues/19) [#19](https://github.com/simiancraft/google-mcp-suite/issues/19)

## [1.17.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.16.0...v1.17.0) (2026-07-24)

### Features

* **gmail:** add savePath to download_attachment for disk writes ([1dda2f4](https://github.com/simiancraft/google-mcp-suite/commit/1dda2f491fd74dfddcd0ae96b3f3719318b8beed))

## [1.16.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.15.0...v1.16.0) (2026-07-19)

### Features

* **sheets:** add named-range updates, metadata writes, slicers, and the full chart families ([4cade15](https://github.com/simiancraft/google-mcp-suite/commit/4cade15394569e2ed01cbe42f5ac77d5538167cc))

### Bug Fixes

* **sheets:** derive the filter-clearing mask once, not twice ([4cf4fda](https://github.com/simiancraft/google-mcp-suite/commit/4cf4fda77e632e6fb43f958fdcde2b50c4503290))
* **sheets:** let update_slicer_spec clear a filter ([9a942fd](https://github.com/simiancraft/google-mcp-suite/commit/9a942fd8b1b666b6b7a5429b7015c7c94673f779))
* **sheets:** make the chart curation and metadata contracts exact ([1bbd53c](https://github.com/simiancraft/google-mcp-suite/commit/1bbd53cab9c0959213da0b8ccdeecfa0d33dab63))

## [1.15.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.14.0...v1.15.0) (2026-07-19)

### Features

* **sheets:** add the layout and dimension operations ([bc9a4b5](https://github.com/simiancraft/google-mcp-suite/commit/bc9a4b5f11e6db0c794353c48aa72051b14c3e6b))

### Bug Fixes

* **sheets:** harden the layout operations after review ([f01058e](https://github.com/simiancraft/google-mcp-suite/commit/f01058e91dec72cf9220b8b47fce30fd9cf0e9f7))
* **sheets:** update_embedded_object_position is not idempotent ([83c9ee0](https://github.com/simiancraft/google-mcp-suite/commit/83c9ee06ae5aa75b09cc96511ec6f44da1238050))

## [1.14.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.13.0...v1.14.0) (2026-07-19)

### Features

* **sheets:** add the data operations: sort, filters, and grid editing ([9ed5265](https://github.com/simiancraft/google-mcp-suite/commit/9ed52653e12f4ed297c5372e194352eb1212ae19))

### Bug Fixes

* **sheets:** finish the data-operations convergence pass ([4cb2ecc](https://github.com/simiancraft/google-mcp-suite/commit/4cb2ecc928660338c9a215f0dec21e7c568e54bb))
* **sheets:** harden the data operations after review ([49dfa54](https://github.com/simiancraft/google-mcp-suite/commit/49dfa54fb234f1cf7081cceb4cc4d7641170df5c))
* **sheets:** repair the convergence-pass build ([4b36aab](https://github.com/simiancraft/google-mcp-suite/commit/4b36aab4d9e8b62e27e92ae23d442369ce9fb84f))

## [1.13.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.12.0...v1.13.0) (2026-07-19)

### Features

* **sheets:** add cell content writes: update_cells, merge_cells, unmerge_cells ([54fd148](https://github.com/simiancraft/google-mcp-suite/commit/54fd148ecec7127f9d56609a885cce9bf02c6dea))
* **sheets:** add conditional format rules, data validation, and protected ranges ([f98eba7](https://github.com/simiancraft/google-mcp-suite/commit/f98eba7ab8c04166aec264902597671a3b391b82))

### Bug Fixes

* **sheets:** close the review loop on the reactive layer readout and docs ([b29886b](https://github.com/simiancraft/google-mcp-suite/commit/b29886bf898ccdd822ee48412623df4a1a777c35))
* **sheets:** correct the cell-content contracts after review ([ad02dd4](https://github.com/simiancraft/google-mcp-suite/commit/ad02dd490c18f4c072403038dd00aa11b1ad6942))
* **sheets:** expand the update_cells format mask per subkey ([0969278](https://github.com/simiancraft/google-mcp-suite/commit/0969278c42db18029cad99187254cddb056cb641))
* **sheets:** finish the reactive-layer convergence pass ([9cadfcf](https://github.com/simiancraft/google-mcp-suite/commit/9cadfcfab813789c8bd669e20824450cdcb56d93))
* **sheets:** harden the reactive layer after review ([25c3e79](https://github.com/simiancraft/google-mcp-suite/commit/25c3e7930dc14693d1053872893c950612d5ffc1))

### Documentation

* **sheets:** drop the run-spanning cell-link claim from TextFormatRun ([1e47bfa](https://github.com/simiancraft/google-mcp-suite/commit/1e47bfab8db93cb19c7cf0de68629a80adef9fcd))
* **sheets:** settle the cell-content terminology and link semantics ([68d8417](https://github.com/simiancraft/google-mcp-suite/commit/68d8417d8239f02a2b63dbd85956ab883b7dc077))

## [1.12.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.11.2...v1.12.0) (2026-07-19)

### Features

* **sheets:** add chart methods via batchUpdate ([c36a696](https://github.com/simiancraft/google-mcp-suite/commit/c36a6966d1a67ea240a016fb3a93995782eb24e2)), closes [#27](https://github.com/simiancraft/google-mcp-suite/issues/27)
* **sheets:** add dimension methods via batchUpdate ([c341b89](https://github.com/simiancraft/google-mcp-suite/commit/c341b89190c1b012e859972bbd3bdb70e6210292)), closes [#27](https://github.com/simiancraft/google-mcp-suite/issues/27)
* **sheets:** add formatting methods via batchUpdate ([113578e](https://github.com/simiancraft/google-mcp-suite/commit/113578e7dcffa66d55edd728e745a1e0040baf7b)), closes [#27](https://github.com/simiancraft/google-mcp-suite/issues/27)
* **sheets:** add named-range methods via batchUpdate ([640692d](https://github.com/simiancraft/google-mcp-suite/commit/640692deeaeab02e1e137881cbfee3a308fad52d)), closes [#27](https://github.com/simiancraft/google-mcp-suite/issues/27)
* **sheets:** add sheet management via curated batchUpdate requests ([072fb85](https://github.com/simiancraft/google-mcp-suite/commit/072fb8542628c21c44f15e88f33afb0be4ef9d02)), closes [#27](https://github.com/simiancraft/google-mcp-suite/issues/27)

### Bug Fixes

* **sheets:** enforce the ColorStyle oneof at the carrier ([0715fb9](https://github.com/simiancraft/google-mcp-suite/commit/0715fb9bf32e833a3f03d541e4a3f9fa04a80a42))
* **sheets:** reclassify grid resize as destructive, tighten input domains ([5dbc896](https://github.com/simiancraft/google-mcp-suite/commit/5dbc896e402feccf7d65f4c34644738e0c545896)), closes [#76](https://github.com/simiancraft/google-mcp-suite/issues/76)
* **sheets:** tighten validation and correct describes per review ([ab25cce](https://github.com/simiancraft/google-mcp-suite/commit/ab25cce8140ffafed6db3858ce9c31238a9d1277))

### Refactoring

* **sheets:** split format carriers out of lib/requests ([250435e](https://github.com/simiancraft/google-mcp-suite/commit/250435e7a64aa45100075624ad00fe1313e9dc2d))

### Documentation

* finish the toolset-staleness sweep, source the behavioral claims ([649793f](https://github.com/simiancraft/google-mcp-suite/commit/649793f9226ed87c3d9682124db546f49531ac12))
* **readme:** date the no-MCP-toolset claim for Sheets and Docs ([b244913](https://github.com/simiancraft/google-mcp-suite/commit/b244913e521e70817171278e97b52c65006a6313)), closes [#76](https://github.com/simiancraft/google-mcp-suite/issues/76)
* update front-door operation counts and pin them to the registries ([1f7cdf4](https://github.com/simiancraft/google-mcp-suite/commit/1f7cdf40229bc68872a20707d1912124c2ac547c))

## [1.11.2](https://github.com/simiancraft/google-mcp-suite/compare/v1.11.1...v1.11.2) (2026-07-02)

### Bug Fixes

* **lib:** heal stale instance credentials on invalid_grant ([70b19dc](https://github.com/simiancraft/google-mcp-suite/commit/70b19dc69e775077b9ae880ae23964f01fdc2b10))

## [1.11.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.11.0...v1.11.1) (2026-07-02)

### Bug Fixes

* **doctor:** route unknown-command usage to stderr ([#64](https://github.com/simiancraft/google-mcp-suite/issues/64)) ([38a50a9](https://github.com/simiancraft/google-mcp-suite/commit/38a50a9cf80b2ce8b0d3ecd46d80a4b1ba6e70ca))

## [1.11.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.10.2...v1.11.0) (2026-07-02)

### Features

* **suite:** add google-mcp-suite dispatcher bin ([4a3c5c5](https://github.com/simiancraft/google-mcp-suite/commit/4a3c5c543b78d27899e165fdfbca5fe7d99434b0))

### Bug Fixes

* **suite:** JSON-escape the echoed unknown-service name ([67f04bf](https://github.com/simiancraft/google-mcp-suite/commit/67f04bf6250b57ad54908c4242fba65014be5027))

### Documentation

* describe the suite front-door bin in README and AGENTS.md ([6201b9e](https://github.com/simiancraft/google-mcp-suite/commit/6201b9e06636e0109788a61beee39fd569285847))
* register the dispatcher in the new-service playbooks ([c35c3ea](https://github.com/simiancraft/google-mcp-suite/commit/c35c3eac75f9d3066f686bbcc45c7d8ad2abb34e))

## [1.10.2](https://github.com/simiancraft/google-mcp-suite/compare/v1.10.1...v1.10.2) (2026-06-26)

### Documentation

* **ci:** correct stale actions/checkout version comments ([2f0114e](https://github.com/simiancraft/google-mcp-suite/commit/2f0114e73033e1b30b404fb8c58c1f11a47b84b2))

## [1.10.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.10.0...v1.10.1) (2026-06-13)

### Documentation

* **notice:** drop bare SPDX identifiers from attribution prose ([87c8e72](https://github.com/simiancraft/google-mcp-suite/commit/87c8e7253b6a0acf4c3e96a3616bf7315df9418f))

## [1.10.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.9.1...v1.10.0) (2026-06-12)

### Features

* **lib:** add ownLookup and readJsonFile utils ([c2472d8](https://github.com/simiancraft/google-mcp-suite/commit/c2472d8850da93e70b8b85eb81a13e4b0fce8418))

### Refactoring

* adopt the shared spellings at three stragglers ([8c1776c](https://github.com/simiancraft/google-mcp-suite/commit/8c1776cc7faa7f0384130564ed9e60254d061c22))
* **auth:** route the on-disk JSON boundary through readJsonFile ([9b10783](https://github.com/simiancraft/google-mcp-suite/commit/9b1078325a49bf6f532615eae64420e1975b3db7))
* **lib:** group the protocol surface by idea ([75369af](https://github.com/simiancraft/google-mcp-suite/commit/75369af281e6db8e28461f9b826506871b1122fe))
* **lib:** merge the optionality policy into one root module ([822824b](https://github.com/simiancraft/google-mcp-suite/commit/822824b39aed47a777c3cd9bb70b6d146a720827))
* **lib:** rename consts.ts back to limits.ts and lift the cap refusal ([e5eb2d4](https://github.com/simiancraft/google-mcp-suite/commit/e5eb2d4e46ffa0aee3527d936befd61c4285c184))

### Documentation

* **doctor:** the dependency statement includes lib's shared utilities ([eb018dd](https://github.com/simiancraft/google-mcp-suite/commit/eb018dd8a6cf78274240b657dc9da0029233d975))
* position npm metadata around Google Workspace MCP phrasing ([643aa47](https://github.com/simiancraft/google-mcp-suite/commit/643aa47ee6066b6e93dd94acabb2b354ffb9e559))
* write the lib conventions where contributors will find them ([f520784](https://github.com/simiancraft/google-mcp-suite/commit/f5207846fc3dd5f65c4a828bad4b7d20a8dd38a5))

## [1.9.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.9.0...v1.9.1) (2026-06-11)

### Documentation

* **adopting:** cite doctor's identity mapping in the verify gate ([d3caf77](https://github.com/simiancraft/google-mcp-suite/commit/d3caf776ea2f89bb20ade35276739785a932416b))
* **provisioning:** genericize the Phase 6 example ([012ba39](https://github.com/simiancraft/google-mcp-suite/commit/012ba39d929b3f54c86ad966370c8976f7c3c2ca))
* **readme:** align the quickstart auth and registration examples ([ade3cd4](https://github.com/simiancraft/google-mcp-suite/commit/ade3cd48e8efa73ee0a6f28efa72d57f0b3401c6))

## [1.9.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.8.0...v1.9.0) (2026-06-11)

### Features

* extend strict inputs to every nested object ([74a0aa2](https://github.com/simiancraft/google-mcp-suite/commit/74a0aa25f8ac659274f52ab052be1daf76fc53ee))
* **lib:** prettify validation errors in the tool envelope ([928f504](https://github.com/simiancraft/google-mcp-suite/commit/928f504a6c69f1aaa92f82f122b70cdf96b4f941))
* reject unknown input keys suite-wide (strictObject) ([c334de2](https://github.com/simiancraft/google-mcp-suite/commit/c334de24fddd4566bbfbf14445baafe4edf85a94))

### Bug Fixes

* **auth:** add CSRF state and PKCE to the consent flow ([585c272](https://github.com/simiancraft/google-mcp-suite/commit/585c2727cd90076dae838c6190a430c13bc37c58))
* **auth:** answer absolute-form request targets with 400 ([8cf4801](https://github.com/simiancraft/google-mcp-suite/commit/8cf480117d958b01f708ff889caa37edd9c0952c))
* **auth:** bind the consent callback to loopback only ([d38ef6e](https://github.com/simiancraft/google-mcp-suite/commit/d38ef6e67b5a3a19aa49b6f5e7ff5e53d2048831))
* close the iteration-4 review tail ([42c6b7b](https://github.com/simiancraft/google-mcp-suite/commit/42c6b7ba6e74f5bf44650087edbb7a4bbee3e189))
* **drive:** cap read_file_content at the suite's content ceiling ([26785f5](https://github.com/simiancraft/google-mcp-suite/commit/26785f560afc67b9005b15e5da8587ce956d720a))
* **drive:** guard the conversions map and centralize the cap errors ([b41707a](https://github.com/simiancraft/google-mcp-suite/commit/b41707ac3c86474e87055d49949d455d76637c06))
* harden the consent flow edges and cap the suggest scan ([8069ec5](https://github.com/simiancraft/google-mcp-suite/commit/8069ec58aaee7b296d61930ad2cf0d0064e66a77))

### Refactoring

* centralize the media cast and the transfer ceiling ([52273c1](https://github.com/simiancraft/google-mcp-suite/commit/52273c14c34914b7adbd4116ba8af34a602394bb))
* derive enum narrows from entities and harden projections ([160ed92](https://github.com/simiancraft/google-mcp-suite/commit/160ed92b4fab7eaa49025a5e75958c4a6c5df667))
* **drive:** make the last map lookup and cap call sites uniform ([0f695f9](https://github.com/simiancraft/google-mcp-suite/commit/0f695f9f12e52cb7356f2104e3cb4f9fed08563f))
* **lib:** lift capabilities ceremony and vocabulary sentence ([3dfe462](https://github.com/simiancraft/google-mcp-suite/commit/3dfe46220430138d20fc2277a565ae6658a28bac))
* **lib:** lift the wing surface-pin ceremony into one helper ([70cbe07](https://github.com/simiancraft/google-mcp-suite/commit/70cbe0794be561a5285711f68085283f9e2fafc7))

### Documentation

* cite the Drive operational matrix ([#44](https://github.com/simiancraft/google-mcp-suite/issues/44)) alongside the others ([a4fbebd](https://github.com/simiancraft/google-mcp-suite/commit/a4fbebde9d31702a0522f3b800918fe54c0dcc8b))
* correct the security policy, license attribution, and stale claims ([cdfbc82](https://github.com/simiancraft/google-mcp-suite/commit/cdfbc827605b133162c32b9a20dfc0dacbacb8f4))
* **gmail:** backfill .describe() on operation schemas ([9d53bda](https://github.com/simiancraft/google-mcp-suite/commit/9d53bda747972b289c723383a0326c917b3c7fe0))
* iteration-3 prose corrections ([aedd84b](https://github.com/simiancraft/google-mcp-suite/commit/aedd84b361536de7ce2f7d5ec94d57b85a2f8495))
* sweep the guides and READMEs current with the shipped tree ([b720d51](https://github.com/simiancraft/google-mcp-suite/commit/b720d51727496383bfb1ab642db587e8ea6acf12))

# [1.8.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.7.0...v1.8.0) (2026-06-11)


### Features

* **pkg:** ship the adoption docs in the npm tarball ([2ac73f3](https://github.com/simiancraft/google-mcp-suite/commit/2ac73f37bc10b2cb3eb9498f24a821b8e5568b65))

# [1.7.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.6.0...v1.7.0) (2026-06-11)


### Features

* **doctor:** register drive as implemented with a live probe ([ab0c4a0](https://github.com/simiancraft/google-mcp-suite/commit/ab0c4a0cc455a192ebd37eab46fac6e21fc3793d))
* **drive:** add the comment and reply methods ([bf5fcc1](https://github.com/simiancraft/google-mcp-suite/commit/bf5fcc1f14798578bdc3da8239c7af5d2d01e232))
* **drive:** add the file content tools ([db94e44](https://github.com/simiancraft/google-mcp-suite/commit/db94e441e253bf46bc1af50a966ddce5b77c5275)), closes [#38](https://github.com/simiancraft/google-mcp-suite/issues/38)
* **drive:** add the file metadata methods ([e358a50](https://github.com/simiancraft/google-mcp-suite/commit/e358a50f4c54f5020e9b12a137e4ecc0bc530134))
* **drive:** add the file read tools ([9120cab](https://github.com/simiancraft/google-mcp-suite/commit/9120cab26b24b6bcd95c8d5af3cdfd4c522aeb0c))
* **drive:** add the file write tools ([236e5a5](https://github.com/simiancraft/google-mcp-suite/commit/236e5a57655d3cf6ed8e41fbdd8dc20e7ef823af))
* **drive:** add the revision methods ([777b8c3](https://github.com/simiancraft/google-mcp-suite/commit/777b8c383f7377d3d1ac1821a64d4d9d3d9cf9d2))
* **drive:** add the shared drive and about methods ([94d9300](https://github.com/simiancraft/google-mcp-suite/commit/94d9300e4c50344d5bc9fa06980f4d615eaebb22))
* **drive:** scaffold the drive service skeleton ([9f96f90](https://github.com/simiancraft/google-mcp-suite/commit/9f96f9082f50c2badd7a34e447f1de0436a131b5))

# [1.6.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.5.0...v1.6.0) (2026-06-11)


### Bug Fixes

* **docs:** apply the styling panel's findings ([202187f](https://github.com/simiancraft/google-mcp-suite/commit/202187f4a6a27ce32000643ce5716af4dbe93046))


### Features

* **docs:** add the bullet operations ([506d063](https://github.com/simiancraft/google-mcp-suite/commit/506d0635b216f265cd305d61af6beb64ed8898da))
* **docs:** add the paragraph styling operation ([e2d2d02](https://github.com/simiancraft/google-mcp-suite/commit/e2d2d02e6719de95764e0fc60d01c0cdd9bbd48f))
* **docs:** add the text styling operation ([535651e](https://github.com/simiancraft/google-mcp-suite/commit/535651ead9e316467517ee3e4a13b9886e43302e))

# [1.5.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.4.1...v1.5.0) (2026-06-11)


### Bug Fixes

* **docs:** apply the review panel's findings ([5255a64](https://github.com/simiancraft/google-mcp-suite/commit/5255a64f59e9a20c5d064fb8d34f12c4206f42f2)), closes [#41](https://github.com/simiancraft/google-mcp-suite/issues/41)


### Features

* **docs:** add document creation ([f8f3464](https://github.com/simiancraft/google-mcp-suite/commit/f8f34648f3fc59c446df3b7366232d98e04bfbdc))
* **docs:** add the curated text-editing operations ([b98eefe](https://github.com/simiancraft/google-mcp-suite/commit/b98eefebaa77868309d95b3ce88c372c3eedc609)), closes [#35](https://github.com/simiancraft/google-mcp-suite/issues/35)
* **docs:** add the document read path ([d2b9f07](https://github.com/simiancraft/google-mcp-suite/commit/d2b9f07dfcd9d0159fd7253a8da99912b5b97ee8))
* **docs:** scaffold the docs service skeleton ([97b7ede](https://github.com/simiancraft/google-mcp-suite/commit/97b7ededad58ce0568e9696912960158e892dcb2))
* **doctor:** register docs as implemented with a sentinel probe ([252211d](https://github.com/simiancraft/google-mcp-suite/commit/252211d8812b2b43f929ffa069622b2374c13995))

## [1.4.1](https://github.com/simiancraft/google-mcp-suite/compare/v1.4.0...v1.4.1) (2026-06-11)

Documentation-only release: the recipe docs (EXTENDING.md,
ADDING-A-SERVICE.md, AGENTS.md) updated for the operation-definition
enhancements (annotations, source provenance, server identity). The notes
preset in use through v1.7.0 rendered no docs section; releases cut after
the conventionalcommits preset change will.

# [1.4.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.3.0...v1.4.0) (2026-06-11)


### Bug Fixes

* **lib:** make the capability link unconditional ([998a9bd](https://github.com/simiancraft/google-mcp-suite/commit/998a9bdfc2edb83338a49324ed21b657e5f92e40))


### Features

* cite the source reference page on every operation ([7fa46a2](https://github.com/simiancraft/google-mcp-suite/commit/7fa46a2a62afc351329f312ca5b1ee4f219bd04a))
* **lib:** serve provenance, identity metadata, and instructions ([c06d854](https://github.com/simiancraft/google-mcp-suite/commit/c06d8543a8a4917a540c49f3d567e278f95533b9))
* serve per-service instructions and identity metadata ([5ce7ccd](https://github.com/simiancraft/google-mcp-suite/commit/5ce7ccdf8a88839d1e0b750d7ef1a590df6875f8))

# [1.3.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.2.0...v1.3.0) (2026-06-11)


### Features

* **calendar:** annotate every operation with the four MCP hints ([737eaef](https://github.com/simiancraft/google-mcp-suite/commit/737eaef76e17e6ac6594da21b29cb6452abe1272))
* **gmail:** annotate every operation with the four MCP hints ([2813fd4](https://github.com/simiancraft/google-mcp-suite/commit/2813fd44c15825b6846ed87d9653031e03147377))
* **lib:** carry MCP tool annotations on operations ([51d98bd](https://github.com/simiancraft/google-mcp-suite/commit/51d98bdf7d84ac3ae58eabc1505a498c64946f15))
* **sheets:** annotate every operation with the four MCP hints ([b26d65e](https://github.com/simiancraft/google-mcp-suite/commit/b26d65e156fdfa29aeee2c04f4c2bb49771dcee9))

# [1.2.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.1.0...v1.2.0) (2026-06-11)


### Bug Fixes

* **calendar:** drop unknown reminder methods instead of coercing to popup ([b5f8aa3](https://github.com/simiancraft/google-mcp-suite/commit/b5f8aa3c7f3ef67606796a030e1dd04568bfa845))
* **calendar:** reject malformed working-hour bounds in suggestSlots ([87936da](https://github.com/simiancraft/google-mcp-suite/commit/87936da23d7edfe938104eb9b9c632399668a2af))
* **lib:** derive the capabilities header from the rendered groups ([6614b68](https://github.com/simiancraft/google-mcp-suite/commit/6614b688344069cbff69f0f5bb9f264119ab60a4))
* **lib:** guard operation dispatch against inherited Object keys ([52a1a96](https://github.com/simiancraft/google-mcp-suite/commit/52a1a960cd99896497091b1539dc2d1b82737651))
* **sheets:** drop the typographic apostrophe from copy_sheet's description ([9a5c89f](https://github.com/simiancraft/google-mcp-suite/commit/9a5c89fc279b0e2dfa6e9ed9d73d26581b8300e0))


### Features

* **doctor:** register sheets as implemented with a live probe ([c24140e](https://github.com/simiancraft/google-mcp-suite/commit/c24140ed6340c6f090a14e4b36c3771e6048df11))
* **sheets:** add the batch values operations ([913ec4c](https://github.com/simiancraft/google-mcp-suite/commit/913ec4ceed7d7214e9046e507c5bd02438a1f91a))
* **sheets:** add the data-filter values operations ([d06b175](https://github.com/simiancraft/google-mcp-suite/commit/d06b1755e86c1861deaa32cf1943d8d97d122e11))
* **sheets:** add the developer metadata operations ([dd8e8b3](https://github.com/simiancraft/google-mcp-suite/commit/dd8e8b37ebbb6b43ed174c1a5b0596847266212e))
* **sheets:** add the sheet copy operation ([38729c1](https://github.com/simiancraft/google-mcp-suite/commit/38729c10df6321a8358bf3d4d147250040cba996))
* **sheets:** add the spreadsheet and values read path ([6757dc7](https://github.com/simiancraft/google-mcp-suite/commit/6757dc7f35d8b6c5f332b19defc14d493b11f0ad)), closes [#28](https://github.com/simiancraft/google-mcp-suite/issues/28)
* **sheets:** add the spreadsheet and values write path ([99c6ac0](https://github.com/simiancraft/google-mcp-suite/commit/99c6ac03a0e2f96983e372a7763d1dd5f880b541))
* **sheets:** scaffold the sheets service skeleton ([fb3268f](https://github.com/simiancraft/google-mcp-suite/commit/fb3268f981d66b93ac5666e257cf32f08e9c7dab))

# [1.1.0](https://github.com/simiancraft/google-mcp-suite/compare/v1.0.0...v1.1.0) (2026-06-10)


### Bug Fixes

* **calendar:** refuse suggest_time on unreadable calendars; bound pageSize; lift Meet helper ([0ed36ca](https://github.com/simiancraft/google-mcp-suite/commit/0ed36ca454b22ec02ec971d0757b3228964a8f66))


### Features

* **calendar:** add availability and account methods (freebusy, colors, settings) ([fd69d85](https://github.com/simiancraft/google-mcp-suite/commit/fd69d85b4d3a0d346392dd3f3aebbab7a000a0fe)), closes [#21](https://github.com/simiancraft/google-mcp-suite/issues/21)
* **calendar:** add calendar entry methods (get, add, update, remove) ([95e99bc](https://github.com/simiancraft/google-mcp-suite/commit/95e99bc929c23d3d042f26fca17bfb4e996bc702))
* **calendar:** add calendar resource methods (get, create, update, delete, clear) ([c1c3532](https://github.com/simiancraft/google-mcp-suite/commit/c1c35329f8be00ade2323630144f92ab8b30dfc1))
* **calendar:** add event methods (instances, move, quickAdd, patch) ([5b07b59](https://github.com/simiancraft/google-mcp-suite/commit/5b07b59938da3e605d759fceb7b447f64d7d33fd))
* **calendar:** add event read tools (list_events, get_event) ([85ccd0e](https://github.com/simiancraft/google-mcp-suite/commit/85ccd0e2fa57590def7fd30c4db2fc9a76ca2b76))
* **calendar:** add event write tools (create, update, delete, respond) ([dd33a0a](https://github.com/simiancraft/google-mcp-suite/commit/dd33a0a83990f5ac654811b79ea9076562007bae))
* **calendar:** add list_calendars and suggest_time; 8-tool mirror complete ([e2d09d1](https://github.com/simiancraft/google-mcp-suite/commit/e2d09d16164e86ee3a6eb44f38bfc15a37d36627))
* **calendar:** scaffold the calendar service skeleton ([bfb67f2](https://github.com/simiancraft/google-mcp-suite/commit/bfb67f2798ca283d0ec50a9027efc7aa5ffe9b5a))
* **doctor:** register calendar as implemented with a live probe ([89d1ae7](https://github.com/simiancraft/google-mcp-suite/commit/89d1ae769850a477023fc600e67ede6af3e6ba3d))

# 1.0.0 (2026-06-10)


### Bug Fixes

* **ci:** build workspace dependencies before dependents ([b9f54f8](https://github.com/simiancraft/google-mcp-suite/commit/b9f54f8940bd38169b1e8df7b9749c2b5cc32a00))
* **gmail:** block header injection in compose; mark create_filter destructive ([6d10841](https://github.com/simiancraft/google-mcp-suite/commit/6d1084102c011ffcc28d7be04f8338652eece044))
* **gmail:** bound address and MIME parsing against hostile input ([ed1a87f](https://github.com/simiancraft/google-mcp-suite/commit/ed1a87f2915f39427babd8687475a980e0ea6952))
* **gmail:** parse address headers with addressparser ([f8f434b](https://github.com/simiancraft/google-mcp-suite/commit/f8f434b88e8adfcf9b8a4745d4a9cf0a3825d551))
* **lib:** source server version from package.json ([a796cfa](https://github.com/simiancraft/google-mcp-suite/commit/a796cfaa40d08a99df3a1b01266e5cd8131d2038))


### Features

* **auth:** add shared OAuth with per-account tokens ([8679e5a](https://github.com/simiancraft/google-mcp-suite/commit/8679e5aecf9f62db9c936646170674659f670e4a))
* **auth:** front-load the scope union for all planned services ([f90fe31](https://github.com/simiancraft/google-mcp-suite/commit/f90fe317c3812d4e02d2ff3720d54f60f9d9dd58))
* **doctor:** add provisioning and auth-health micro-CLI ([5172615](https://github.com/simiancraft/google-mcp-suite/commit/517261547ee45f3a87f857737b8aeb20e4c2fcd0))
* **gmail:** add filters, batch ops, and HTML body extraction ([229569b](https://github.com/simiancraft/google-mcp-suite/commit/229569b5dd65ea5dbd6b555178706f0f27f7e65a)), closes [#4](https://github.com/simiancraft/google-mcp-suite/issues/4) [#5](https://github.com/simiancraft/google-mcp-suite/issues/5)
* **gmail:** add list_labels tool with Label/LabelColor entities ([e81c096](https://github.com/simiancraft/google-mcp-suite/commit/e81c096f7e7ba75f6b148bd86ad701c59ccec979))
* **gmail:** add REST methods alongside MCP tools ([ccbb166](https://github.com/simiancraft/google-mcp-suite/commit/ccbb166eb651c4ff8e86c8928e2111de4862429e))
* **gmail:** add the remaining nine Tier-1 tools ([fcb1ae0](https://github.com/simiancraft/google-mcp-suite/commit/fcb1ae02214d188c6079aca3c80572bcf60036f9))
* **gmail:** bind operations to the Gmail client via gmailOperation ([0b2f989](https://github.com/simiancraft/google-mcp-suite/commit/0b2f9897a77ba44d830af2014e0a314479c56b4c))
* **gmail:** complete Batch 1 REST methods (parity) ([5f6bbd2](https://github.com/simiancraft/google-mcp-suite/commit/5f6bbd2e7df856137aef95d8104715741956cd91))
* **gmail:** compose messages with mail-mime-builder ([b87cd43](https://github.com/simiancraft/google-mcp-suite/commit/b87cd433ef37f43ae41ecfce86cac40ef9083fa6))
* **gmail:** generate CAPABILITIES.md and document the tool surface ([7210300](https://github.com/simiancraft/google-mcp-suite/commit/7210300c12b5eddef2c8a37422875ec397dbbdf6))
* **gmail:** project sender and recipients as structured EmailAddress ([6644648](https://github.com/simiancraft/google-mcp-suite/commit/6644648a4b12177845f985b1be727f089da3aed7))
* **gmail:** scaffold the service shell ([8dabeee](https://github.com/simiancraft/google-mcp-suite/commit/8dabeee8738dd3f546db4fdd080ef7ad7a1ba21b))
* **gmail:** tighten zod on forwarding address and label colors ([1cb1c65](https://github.com/simiancraft/google-mcp-suite/commit/1cb1c6559afc2eadd0f6adf6ebc568070bae3285))
* **harness:** add shared tool factory and server ([ae9a2bf](https://github.com/simiancraft/google-mcp-suite/commit/ae9a2bfbbb31b527ffd92cc6d7ecfd008da6cfd6))
* **harness:** render a registry as a Markdown capability table ([11b4a7b](https://github.com/simiancraft/google-mcp-suite/commit/11b4a7b736f8dd66c9708fa08e3ca08e2f28472b))
* **lib:** add a Source column to the capability table ([8fa201b](https://github.com/simiancraft/google-mcp-suite/commit/8fa201b9256872cb5688359080cad9c0919f77db))
* **lib:** add Optional type and the forGoogle boundary adapter ([fc56f1b](https://github.com/simiancraft/google-mcp-suite/commit/fc56f1bcf16d2f1ee08ed969374404c80c2d178c))
* **lib:** reject duplicate wire names when merging operations ([947a06f](https://github.com/simiancraft/google-mcp-suite/commit/947a06ff45fb276ccd42b16ce5a95df3a02b7f80))


### Performance Improvements

* **gmail:** bound list fan-out (fix eager over-fetch) ([3c66f47](https://github.com/simiancraft/google-mcp-suite/commit/3c66f479341310854aa95d4ae4ab2ea7315108b4))
* **gmail:** memoize sender address per client (no dataloader) ([2d41ea5](https://github.com/simiancraft/google-mcp-suite/commit/2d41ea55cac025b4dd6a9be99c58ac70181caec9))
