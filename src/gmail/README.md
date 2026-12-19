# Gmail server

The Gmail MCP server, and the reference (canary) implementation for the
[google-mcp-suite](../../README.md) pattern: `tools/` and `methods/` (verbs) over
`entities/` (nouns), all zod, each an `operation()` from the shared
[`lib`](../lib) and served by `server()` over an [`auth`](../auth) client.

## Capabilities

76<!-- count:gmail.operations --> operations across threads, messages, drafts, labels, filters, and account
settings: search and read (`search_threads`, `get_thread`, `get_message`, `list_messages`), compose
and send (`create_draft`, `reply`, `forward`, `send_message`, `send_draft`), organize (labels,
`batch_modify_messages`, trash/untrash, and spam controls for messages and threads),
attachments (`download_attachment`),
account filters, and settings (vacation replies, auto-forwarding reads, IMAP, POP,
and language), sending identities, forwarding destinations, mailbox history,
S/MIME certificates, CSE identities and keypairs, and RFC 822 message insert/import.
Send-as updates support the primary address only; SMTP relay inputs
and custom alias changes are unavailable under user OAuth. Forwarding destinations
can be inspected, but not created or removed. Delegate operations require service
accounts, including reads, and are not offered.
Auto-forwarding updates require delegated service accounts and are not offered.
History reads accept a saved checkpoint and return one page of changes; expired
checkpoints require a full resync. Use `get_profile` for a fresh historyId or
the optional historyId returned with a message or thread. Insert and import store base64url RFC 822
messages through JSON without sending them; the decoded ceiling is 25 MiB, and
Gmail can reject smaller payloads. Import can add calendar meetings; `deleted`
stores the new message only in Workspace Vault.

S/MIME writes support the primary address only, with hosted S/MIME enabled by an
administrator. Supported editions are Frontline Plus, Enterprise Plus, Education
Fundamentals, Education Standard, and Education Plus. Private keys and passwords
are never returned. CSE requires Frontline Plus, Enterprise Plus, Education
Standard, or Education Plus, admin-enabled CSE and hardware key encryption, and
the Assured Controls or Assured Controls Plus add-on. Key metadata can contain
sensitive opaque service data. Disabling a key blocks decryption and signing;
obliteration after more than 30 disabled days cannot be undone. Prerequisite
sources and the per-method OAuth audit are in [COVERAGE.md](./COVERAGE.md).

Every operation carries the four MCP annotation hints. Destructive operations
(⚠️, `destructiveHint`) include removals, `mark_message_spam`, `mark_thread_spam`,
both sensitive label tools, CSE key disabling, `send_draft`,
`update_vacation`, `update_imap`, and `update_pop`. `send_message` and
`create_filter` carry the hints Google publishes for them and are not marked
destructive. Sends and `update_vacation` are open-world.

The full, always-current list is [`CAPABILITIES.md`](./CAPABILITIES.md),
regenerated from the registries with `bun run capabilities`; what is implemented
versus Google's full surface is mapped in [`COVERAGE.md`](./COVERAGE.md). An MCP client
discovers the live surface, with input and output JSON Schema, from the server's
`tools/list`.

`create_draft` accepts local files and base64 content in the same `attachments`
array, up to 25 MiB combined before encoding. For inline images, set `inline: true`
on a base64 entry and use `src="cid:attN"` in `htmlBody`, counting all entries
from zero. Set `includeSignature: true` to append the Gmail web signature to
the supplied or derived HTML while keeping the plain text unchanged.
`send_message`, `update_draft`, `reply`, and `forward` accept base64 entries
only, up to 25 MiB combined, and remove every `<img>` that does not reference
an inline attachment.

Compose operations upload RFC 822 media with JSON metadata for threading.
The complete MIME-encoded message, including headers, bodies, and attachments,
is limited to 36,700,160 bytes (35 MiB). Attachment base64 encoding and line
folding count toward that limit. The server rejects oversize messages locally,
reporting both the encoded byte count and the limit. Resumable upload has the
same size limit; see [COVERAGE.md](./COVERAGE.md).

Gmail stores a text body of about 1 MB or more apart from the message.
`get_message`, `get_draft`, and `update_draft` read it back as `plaintextBody`
or `htmlBody`, up to 25 MiB, instead of listing it as an attachment; see
[COVERAGE.md](./COVERAGE.md).

## Layout (`src/gmail/`)

```
index.ts        # server({ name, title, description, instructions, operations, client }); the bin entry
tools/          # MCP-sourced ops; registry.ts + one folder per tool
                #   <tool>/ index.ts + handler.ts + schema.ts + handler.test.ts
methods/        # REST-sourced ops; same construction
entities/       # PascalCase zod domain objects (Label, Thread, Draft, ...)
lib/            # projections: REST entity -> documented shape
```

Scopes are not declared here; every account is authorized once for the
front-loaded union in [`auth`](../auth) (`config.ts` `SCOPES`).

Tool vocabulary is lifted from Google's MCP reference pages
(`https://developers.google.com/workspace/gmail/api/reference/mcp`), used for
discovery only; the handlers reimplement over the Gmail REST API.

## Run

Point your MCP client at one instance per account:

```json
{
  "mcpServers": {
    "gmail-personal": {
      "command": "google-mcp-gmail",
      "env": { "GOOGLE_MCP_ACCOUNT": "personal@example.com" }
    },
    "gmail-work": {
      "command": "google-mcp-gmail",
      "env": { "GOOGLE_MCP_ACCOUNT": "work@example.com" }
    }
  }
}
```

Or run it bare (debugging, smoke tests), bound by the same env var:

```sh
GOOGLE_MCP_ACCOUNT=personal@example.com google-mcp-gmail        # serve
GOOGLE_MCP_ACCOUNT=personal@example.com google-mcp-gmail auth   # authorize the account
```
