# google-mcp-host

Every service, every account, one process, over MCP's Streamable HTTP
transport. Each client connection is its own MCP session (its own `Server`,
built from the same definition the stdio bin uses), so the wire surface is
identical to `google-mcp-<service>`; only the process count changes.

## Why one process

Stdio is fine for one client. Choose the shared host when more than one
agent or session runs on the box, or when a client spawns MCP servers per
thread and never closes them, as Codex `app-server` does. Stdio multiplies
processes by services, accounts, and client sessions; hundreds of idle Node
processes can consume memory and spill into swap. The host keeps those
client sessions in one process and reaps idle sessions, so a new agent does
not need another set of server processes.

## Why it is a peer

Host knows the services; no service imports host. Its repository dependencies
are exactly `src/<service>/service.ts` (nothing deeper), `src/auth`, and
`src/lib`; `src/suite/dispatch.ts` is imported only by the registry drift test.
The shared definitions let host serve the same operations over HTTP without
importing a service's stdio entry or reaching into its implementation.
`services.test.ts` pins this dependency direction as well as registry parity.

## Layout

```text
src/host/
  index.ts      # bin entry, account selection, startup errors, and shutdown
  cli.ts        # flags, defaults, validation, and usage
  host.ts       # HTTP routing, authentication, sessions, and idle reaping
  health.ts     # the loopback /healthz route and the --healthcheck probe
  body.ts       # bounded request bodies, shared by both listeners
  services.ts   # service definitions bound to per-account server factories
  setup/        # the opt-in setup listener (--setup)
    setup.ts    #   the listener and its routes
    guard.ts    #   Host, method, Origin, and media-type checks; security headers
    session.ts  #   login codes, the session, CSRF tokens, and the attempt limit
    consent.ts  #   the one waiting authorization and its redirect URI
    pages.ts    #   server-rendered HTML and the stylesheet
```

## Run

```sh
google-mcp-host                                 # every roster account, port 8765, loopback
google-mcp-host --account <account> --port 9000  # a subset, another port
google-mcp-suite host                           # same thing via the front door
```

Sessions live at `http://127.0.0.1:8765/<account>/<service>`. Accounts come
from `~/.google-mcp/accounts.json` (or the token files on disk), read again
whenever a session opens, so an account authorized while the host runs is
served on its next session without a restart; `--account` fixes the list
instead. Services are `gmail`, `calendar`, `drive`, `docs`, and `sheets`. Run
it under a process supervisor, such as systemd or launchd.

## Run as a user service

Install with `npm install -g google-mcp-suite`. A supervisor does not see
your shell's PATH: a Node installed by nvm, fnm, or volta is invisible to it,
and even an absolute path to the npm shim fails at its `#!/usr/bin/env node`
line. Both templates below therefore take `<node-bin-directory>`, the
absolute directory holding `node` and the global `google-mcp-host` shim
(`dirname "$(command -v node)"` in a shell where the host runs).

Keep the bearer token in `$HOME/.google-mcp/host.env` with mode 0600. Both
supervisors below read that same file; use a random hex string, which needs
no quoting, in place of the placeholder:

```sh
umask 077
mkdir -p "$HOME/.google-mcp"
printf 'GOOGLE_MCP_HOST_TOKEN=%s\n' "<secret>" > "$HOME/.google-mcp/host.env"
chmod 600 "$HOME/.google-mcp/host.env"
```

### systemd user unit

Save as `$HOME/.config/systemd/user/google-mcp-host.service`:

```ini
[Unit]
Description=Google MCP shared host

[Service]
Environment=PATH=<node-bin-directory>:/usr/local/bin:/usr/bin:/bin
ExecStart=<node-bin-directory>/google-mcp-host
EnvironmentFile=%h/.google-mcp/host.env
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
```

`Restart=on-failure` also retries the exit-1 "port in use" case until
systemd's start limit trips, so if the unit flaps, probe the port first
(below); another host already owns it.

```sh
systemctl --user daemon-reload
systemctl --user enable --now google-mcp-host
```

On a headless box, `loginctl enable-linger` keeps the user manager running
after logout and starts it at boot. On WSL2, enable systemd in `/etc/wsl.conf`
with `[boot]` and `systemd=true`, then restart the distribution as described
in [Microsoft's systemd guide](https://learn.microsoft.com/en-us/windows/wsl/systemd).

### launchd user agent

Save as `$HOME/Library/LaunchAgents/com.simiancraft.google-mcp-host.plist`.
Replace `<node-bin-directory>` with the absolute directory containing
Node and the globally installed host, or list their directories separated by
colons. Plist values do not expand `$HOME`; the shell command below does.
The wrapper exports the same `host.env` file used by systemd and clients.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.simiancraft.google-mcp-host</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>set -a; . "$HOME/.google-mcp/host.env"; exec google-mcp-host</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>&lt;node-bin-directory&gt;:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
</dict>
</plist>
```

```sh
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.simiancraft.google-mcp-host.plist"
```

The agent starts at login and stays running for that user's login session;
see [Apple's launchd guide](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html).

## Run in Docker

The image `ghcr.io/simiancraft/google-mcp-suite` runs the host on Node 26 as
uid 1000, for `linux/amd64` and `linux/arm64`. Each release publishes the tags
`X.Y.Z`, `X.Y`, `X`, and `latest`, with a signed build provenance attestation:

```sh
gh attestation verify oci://ghcr.io/simiancraft/google-mcp-suite:<version> --repo simiancraft/google-mcp-suite
```

The repository's `docker-compose.yml` runs it with the setup page on. Write
the bearer token to a file the container's user can read, then start it:

```sh
(umask 077; openssl rand -hex 32 > host-token)   # chown it to 1000 if your uid differs
docker compose up -d
docker compose logs google-mcp                   # the setup login code
```

Open `http://127.0.0.1:8766/`, install the OAuth client, and authorize each
account ([Browser setup](#browser-setup)). MCP clients use
`http://127.0.0.1:8765/<account>/<service>` with the token from `host-token`.

- **Config.** `/data` is the config directory (`GOOGLE_MCP_DIR`):
  `client_secret.json`, `tokens/`, and `accounts.json`. The compose file keeps
  it in the `google-mcp-data` volume. A bind mount must be owned by uid 1000
  (`chown 1000:1000`, mode 0700), or set the service's `user:` to its owner.
- **Token.** The host binds `0.0.0.0` inside the container, so it refuses to
  start without a bearer token. The compose file mounts `host-token` as a file
  secret named by `GOOGLE_MCP_HOST_TOKEN_FILE`, so the token stays out of the
  container's environment and `docker inspect`.
- **Setup.** The image's default command (`--host 0.0.0.0`) keeps setup off;
  the compose file turns it on with `GOOGLE_MCP_HOST_SETUP=1` and
  `--setup-host 0.0.0.0`. Drop both to run without the page.
- **Ports.** Both publish on `127.0.0.1` only. Before Docker Engine 28, hosts
  on the same network segment can reach ports published to `127.0.0.1`, so use
  Engine 28 or later; containers on the same Docker network reach the ports
  however they are published.
- **Hardening.** The compose file runs the container with a read-only root, a
  `/tmp` tmpfs, every capability dropped, and `no-new-privileges`.
- **Files.** `GOOGLE_MCP_FILES_DIR=/files`, and the image has no `/files`, so
  every local file path Gmail reads or writes is refused
  ([File paths](../auth/README.md#file-paths)) until you mount a directory
  there (owned by uid 1000).
- **Health.** The image's `HEALTHCHECK` runs `google-mcp-host --healthcheck`
  against `127.0.0.1:8765`; a host moved to another `--port` needs a matching
  healthcheck.
- **Doctor.** `docker compose exec google-mcp google-mcp-doctor status` reads
  the same `/data`. Authorize through the setup page: `google-mcp-doctor auth`
  inside the container waits for Google's redirect on the container's own
  loopback, which a browser on the host cannot reach.

On a NAS or a remote box, keep both ports on that machine's `127.0.0.1` and
reach them over SSH:

```sh
ssh -L 8765:127.0.0.1:8765 -L 8766:127.0.0.1:8766 <box>
```

To serve MCP to other machines, put a TLS proxy in front of port 8765, and
behind HTTPS give setup its public origin with `--setup-origin`; never publish
port 8766 beyond loopback. Where the volume is snapshotted or backed up,
**Forget here** leaves the token in those copies; use **Revoke at Google and
forget** instead.

`docker compose build` builds the image from a checkout (BuildKit required).

## Browser setup

`--setup` (or `GOOGLE_MCP_HOST_SETUP=1`) opens a second listener, on
`127.0.0.1:8766` by default (`--setup-port`, `--setup-host`), where a browser
shows the OAuth client and each account's token state. It never shares a
port, a credential, or a cookie with the MCP listener, and with it on the host
starts even with no accounts yet.

Open `http://127.0.0.1:8766/`. The host prints a login code to its own log
(the terminal, `journalctl --user -u google-mcp-host`, or `docker logs`);
paste it to sign in. A code works once and lasts 10 minutes, and wrong
guesses do not spend it; all visitors share a budget of 5 attempts a minute.
The session lives in memory for at most an hour (15 minutes idle), one at a
time, and ends on restart.

With no OAuth client installed yet, the page takes the JSON the Cloud console
downloads (pasted, at most 16 KiB) and writes `client_secret.json`. Once a
client is installed, it accepts only a rotated secret for the same
`client_id`; a different client is replaced on disk, never through the page.

To authorize an account, give a label and, for an alias label, the Google
account it is for; consent from any other Google account is refused. A label
already pinned to an address opens Google with that address prefilled, and
naming a different one is refused before Google is opened. The
page links to Google, and Google's redirect lands on `/oauth2callback`, which
only shows a confirm button: finishing takes a POST from the signed-in
session that started the authorization, with its `state`. If the redirect
opens in another browser or profile, that page shows the address to paste
into the setup tab. One authorization waits at a time (it shares the
doctor's consent lock) and expires after 10 minutes. Once the token is saved,
the host closes the account's live MCP sessions, so each client gets 404 on
its old session id and initializes again on the new token.

| Setup reached at | Desktop (`installed`) client | `web` client |
|---|---|---|
| a loopback address | returns to `<that origin>/oauth2callback` | the same; register that exact URI |
| `--setup-origin` (HTTPS) | returns to `http://127.0.0.1:<setup-port>/oauth2callback`; paste the address the browser lands on | returns to `<setup-origin>/oauth2callback`; register it |

Each account has a Remove page with two separate actions. **Forget here**
deletes the token file and the roster entry and closes the account's live MCP
sessions; the grant at Google stays. **Revoke at Google and forget** revokes
first: Google's revocation removes every scope the Google account granted to
the Cloud project, for every client in it, so every install sharing the
project loses that account. The token goes to Google in a POST body, never in
a URL. If Google does not confirm, nothing is removed, and the page shows the
reason with the token taken out.

The page answers only on a loopback IP address, on any port, so a published
container port or `ssh -L 8766:127.0.0.1:8766 <box>` works with no flag;
`localhost` redirects to `127.0.0.1`. Behind a TLS proxy, pass the public
origin with `--setup-origin https://<name>` (or
`GOOGLE_MCP_HOST_SETUP_ORIGIN`) and have the proxy forward the original
`Host` header; plain-HTTP non-loopback origins are refused.

## Detect an already-running host

`GET /healthz` answers 204 to a peer on this machine's loopback address,
before the token check and with no accounts, and `google-mcp-host
--healthcheck [--port <n>]` probes it on `127.0.0.1` and exits 0 or 1. Any
other peer gets the answer an unknown path gets. A host bound to a single
non-loopback address is not reachable on `127.0.0.1`, so the probe fails
there.

Probe before starting another process. A GET without a session id (or a
non-initialize POST) to any served route returns HTTP 400 with
`No session; send an initialize request first`. This is a liveness signal;
it does not initialize a session or call Google:

```sh
curl -i --header "Authorization: Bearer <secret>" 'http://127.0.0.1:8765/<account>/gmail'
```

HTTP 404 means the route is not served; connection refused means no host is
listening at that address and port. HTTP 401 means the host needs the correct
token. If a second launch fails with EADDRINUSE, the CLI exits 1 and prints
`port 8765 is in use; a google-mcp-host is probably already running; point clients at it`
(with the selected port substituted). Probe the listener to confirm it is
the host, then reuse it.

## Point clients at it

Moving to the host is **one name, one transport**. Remove each old stdio
registration first, then register its URL under the same `<service>-<account>`
name. Otherwise the client spawns the stdio copy AND connects to the host.

- Claude Code: `claude mcp remove --scope user <name>`.
- Codex TOML: delete the `command`, `args`, and `env` lines or tables from the
  corresponding `[mcp_servers]` entry before setting its URL.
- `mcpServers` JSON: delete the old command entry, including its `command`,
  `args`, and `env` fields, then replace it with the URL entry below.

Restart existing client sessions after saving the replacement so old stdio
processes can shut down. Substitute placeholders before running these examples.

Use `<url>` = `http://127.0.0.1:8765/<account>/<service>` and the token from
`$HOME/.google-mcp/host.env` (0600), the same file the supervisor reads.

Claude Code:

```sh
claude mcp add --scope user --transport http <name> <url> --header "Authorization: Bearer <secret>"
```

Codex CLI:

```sh
codex mcp add <name> --url <url> --bearer-token-env-var GOOGLE_MCP_HOST_TOKEN
```

This writes the equivalent of the following into `$HOME/.codex/config.toml`:

```toml
[mcp_servers.<name>]
url = "http://127.0.0.1:8765/<account>/<service>"
bearer_token_env_var = "GOOGLE_MCP_HOST_TOKEN"
```

The variable must be exported in the environment of the running Codex client,
not only the supervisor or the registration command. Load it before launching
the client; GUI clients need the same variable in their launch environment:

```sh
set -a
. "$HOME/.google-mcp/host.env"
set +a
codex
```

Use `bearer_token_env_var` for the bearer credential, as described in the
[official OpenAI MCP documentation](https://developers.openai.com/codex/mcp).

For `mcpServers` JSON clients that support HTTP headers:

```json
{
  "mcpServers": {
    "<name>": {
      "url": "http://127.0.0.1:8765/<account>/<service>",
      "headers": { "Authorization": "Bearer <secret>" }
    }
  }
}
```

For the literal Claude and JSON header examples, substitute the secret from
`host.env`; those entries do not read the file themselves. Update them when
the token changes, and restart the host and clients with the matching value.

Keep the `<service>-<account>` instance names; identity is still one account
per session, chosen by the path instead of `GOOGLE_MCP_ACCOUNT`.

## Security

- Binds `127.0.0.1` by default; the OS limits callers to this machine.
- `--token <secret>` (or `GOOGLE_MCP_HOST_TOKEN`, or a file named by
  `GOOGLE_MCP_HOST_TOKEN_FILE`, such as a Docker secret; one source only)
  requires `Authorization: Bearer <secret>` on every request. Anything on the machine can
  otherwise reach your mailbox through the port, so set one on shared hosts,
  and always when binding any other interface. A non-loopback bind without
  a nonempty token is refused, and so is a token that is set but empty. Use
  the per-client token settings above.
- `GOOGLE_MCP_TOKEN` is refused: it names one token file for every account,
  and the host serves each account from its own `tokens/<account>.json`.
- DNS-rebinding protection is on for loopback binds (the `Host` header must be
  an allowed loopback authority, and any `Origin` must be a loopback HTTP
  origin on the bound port). On other binds the `Host` check is off and the
  required token is the guard, but a request carrying an `Origin` header is
  refused, since only browsers send one. `--allow-origin <origin>`
  (repeatable) admits a browser origin on either kind of bind. Both checks run
  before routing.
- The setup listener checks `Host` on every request whatever its bind
  (loopback IP literals, or the `--setup-origin` name), answers only `GET`,
  `HEAD`, and `POST`, requires every `POST` to come from its own origin
  (`Origin`, or `Sec-Fetch-Site: same-origin`) as an HTML form of at most
  64 KiB (a larger one gets 413 and its connection is closed, as the MCP
  listener does past 16 MiB), and requires a session and its CSRF token for
  every signed-in action. Its pages run no script, and every response carries a
  Content-Security-Policy of `default-src 'none'`, `frame-ancestors 'none'`,
  and the related headers. The session cookie is `HttpOnly` and
  `SameSite=Strict` (`Secure` with a `__Host-` name behind HTTPS). The page
  never shows the client secret or any token, including inside an error from
  Google or the network.

## Session semantics

Each logical client connection has its own MCP session, bound to the account
and service path where it initialized. Idle time is measured from the last
request; leaving an SSE stream open does not count as activity. After
`--idle` minutes (default 720; minimum 1), the next reaper pass closes the
session, and requests with its old id receive HTTP 404. The client must send
a new initialize request without that id, as required by the
[MCP session specification](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports#session-management).
This recovery is spec-mandated and unverified per client.

A session keeps the credentials it opened with. The setup page closes an
account's sessions when it saves a new token for it or removes it, with the
same 404. A token written by `google-mcp-doctor auth` reaches only sessions
opened after it; existing ones keep the previous grant until they end or
Google refuses it.

## Health

The host logs one line per session open and close to stderr, and any request
failure with its message (a missing token for an account shows up as a 500
carrying `ENOENT: no such file or directory, open '.../tokens/<account>.json'`;
run `google-mcp-doctor auth <account>` and reconnect; each new session
re-reads the token file). Observed once, with three
concurrent `codex exec` runs and two concurrent `claude -p` runs: Codex closes
its sessions on exit (one DELETE per server entry); Claude Code's
non-interactive runs leave theirs open, so the reaper is what returns that
memory. Neither client spawned a stdio process.
