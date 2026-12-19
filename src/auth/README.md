# Auth (`src/auth`)

Shared OAuth for the google-mcp-suite servers: one Google Cloud OAuth client, one
token per account, authorized once for the front-loaded scope union. Every service
imports this module instead of reimplementing auth.

## What a service uses

- `authorizedClient(account?)`: an authenticated `OAuth2Client` for `account`
  (defaults to `GOOGLE_MCP_ACCOUNT`), built from the stored token. The library
  auto-refreshes the access token from the refresh token.
- `runAuthFlow(account?)`: the browser consent flow; persists that account's token.
  It binds the loopback callback and delegates the consent itself to
  `startConsent()` in `consent.ts` (the lock, authorization parameters, state,
  PKCE, timeout, code exchange, and atomic token write), which any other
  consent surface reuses; `client.ts` reads the shared client secret and,
  for the host's setup page, describes it without the secret
  (`clientSummary()`), installs it (`installClientSecret()`), and revokes an
  account's grant (`revokeToken()`; project-wide at Google; the token goes in
  a form-encoded POST body, never a URL, and is removed from any error it
  rethrows).
- `SCOPES`: the front-loaded scope union across all planned services.
- `loadAccounts()` from `src/auth/accounts.ts`: the account roster shared by
  doctor and host. Auth owns account identity: each entry has a `label` and an
  optional consent login-hint `email`. It reads `accounts.json` from the config
  directory, or infers labels from token files when the roster is absent.
  Every consent records its account with `saveAccount()`: it upserts into an
  existing `accounts.json` (0600), and creates one, seeded from the token
  files, only for an alias with an email; a bare email label needs no roster.
  `removeAccount()` deletes a label's token file and drops its roster entry
  under the consent lock.

## Credential layout

Credentials live outside the repo, in a config directory (default `~/.google-mcp`):

```
~/.google-mcp/
  accounts.json          # optional account roster, shared by doctor and host
  client_secret.json      # the shared OAuth client (Desktop app), from Google Cloud
  tokens/<account>.json   # per-account token, replaced atomically, 0600 inside a 0700 dir
```

Download an **OAuth client (Desktop app)** from your Google Cloud project and place
its JSON at `~/.google-mcp/client_secret.json`. Either the `installed` or `web`
shape is accepted. The host's setup page can install it instead, but only into
an install with no client file yet (created exclusively), or to rotate the
secret of the same `client_id`; it keeps only `client_id`, `client_secret`, and
`project_id`. A different client is refused there, since every saved token was
issued against the installed one: switch clients by replacing the file on disk
and authorizing each account again.

## Environment overrides

All are read lazily, so a host can set them before calling:

| Variable | Meaning | Default |
|---|---|---|
| `GOOGLE_MCP_ACCOUNT` | which account this instance acts as | required |
| `GOOGLE_MCP_DIR` | the config directory | `~/.google-mcp` |
| `GOOGLE_MCP_CLIENT_SECRET` | path to the client secret JSON | `<dir>/client_secret.json` |
| `GOOGLE_MCP_TOKEN` | a specific token file (single-account override) | `<dir>/tokens/<account>.json` |
| `GOOGLE_MCP_FILES_DIR` | the only directory Gmail's and Drive's file paths may read or write | unset: any path outside the credentials |

## File paths

Gmail's compose `attachments` and the `path` of `insert_message` and
`import_message` read local files, and `download_attachment`'s `savePath`
writes one. Drive's `create_file_from_path` and `update_file_from_path` read
the file they upload, `export_file` writes the file it exports, and
`download_file` and `get_operation` write the file a long-running download
produces.
`permittedFilePath()` in `files.ts` checks each path before it is touched:

- The config directory (tokens, `accounts.json`, `host.env`, the lock), the
  client secret, and a `GOOGLE_MCP_TOKEN` file are always refused. Symlinks
  are resolved first, and a hard link or a second mount of the same file or
  directory is matched by device and inode: the config directory and every
  file and directory under it, the client secret, and the token file. The
  config directory is walked for those identities without following the
  symlinks inside it, so such a symlink is matched as a link, not as the file
  it points to.
- With `GOOGLE_MCP_FILES_DIR` set, a path must resolve inside that directory,
  and every path is refused while it does not exist or is not a directory.

Symlinks are resolved one path component at a time. A symlink whose target
does not exist yet resolves to that target, the file a write through it would
create, so both rules apply to the target. Following more than 40 symlinks
fails with `ELOOP`.

An error other than a missing path, such as `EACCES` on a directory that
cannot be searched, is reported as that error, and the path is refused. A
config directory that cannot be read in full therefore refuses every path.

The operation reads or writes the resolved path, so the file checked is the
file touched; `download_attachment` returns that path. It opens the path with
`O_NOFOLLOW`, so a symlink created there after the check fails the write
instead of redirecting it. `export_file`, `download_file`, and
`get_operation` return the resolved path too, and rename a finished file over
it, which replaces such a symlink instead of writing through it. Paths must
be absolute.

## Authorize an account

The agent runs `google-mcp-doctor auth <account>` itself, and the person only
approves consent; see [Agents run this](../doctor/README.md#agents-run-this).

A service also exposes the flow through its `auth` subcommand (it calls `runAuthFlow`):

```sh
GOOGLE_MCP_ACCOUNT=you@example.com google-mcp-gmail auth
```

This prints the consent URL, tries to open a browser on it, and stores the token;
re-run once per account.
Adding a service's scopes later forces re-consent of every account (Google issues a
refresh token only on a fresh grant), which is why `SCOPES` is front-loaded.

Credentials never live in the repo; `.gitignore` blocks the common filenames.

### The callback port

The callback binds to `127.0.0.1` and prefers port 3000. With an `installed`
(Desktop app) client secret, a busy 3000 falls back to an OS-assigned free
port, since Google accepts any loopback port for a Desktop client. A `web`
client secret never falls back: Google accepts only the redirect URIs
registered for it, so a busy port fails with `Callback port <n> is already in
use; choose another --port.` `google-mcp-doctor auth --port <n>` requires that
port to be free, whatever the client kind; `--port 0` asks the OS for one,
which only a Desktop client can use, so a web client is refused before
anything binds. The bound port is printed before browser consent starts.

Only one callback completes a flow. Once a request with the right `state`
starts exchanging its code, any later request to the callback gets 409, and an
exchange still running when the flow times out writes no token.

### Which account consented

Before a token is saved, the consent reads the granted address with Gmail's
`users.getProfile` (`identity.ts`) and holds it to the label's pin: its email
in `accounts.json`, the label itself when it is an email, or an explicit login
hint. A different address is refused with `<label> is pinned to <expected>,
but consent was given as <granted>; nothing was saved`, so picking the wrong
account in Google's chooser cannot bind another mailbox to the label. An alias
with no pin is pinned to the granted address in the roster. When the address
cannot be read (the Gmail API not enabled for the project, say), a pinned
label is refused and an unpinned alias is saved unpinned. A response without
a refresh token is refused too, and the previous token stays in place.

The pin is also settled before the consent starts: a label that has one sends
it to Google as the `login_hint`, and a login hint naming another address is
refused with `<label> is pinned to <expected>, not <hint>; nothing was
started`, before the lock is taken or a Google URL is built.

### One flow at a time

A consent flow holds `tokens/.auth.lock` from before it binds the callback
until it ends, so a second flow under the same config directory fails at once
with `Another authorization is in progress` rather than opening a second
account chooser. A lock older than its flow's timeout plus a minute is stale,
and so is one whose process has exited on this host; the next flow replaces
it. The lock records the host name, because a pid means nothing in another
container's pid namespace: a lock written under another host name (a second
container sharing the config volume) is stale only by age.
