# google-mcp-doctor

Provisioning and auth-health micro-CLI for google-mcp-suite. It answers "is this
install provisioned, authorized, and reachable?" and tells an agent or human the
exact next step. Ships as the `google-mcp-doctor` bin.

## Agents run this

The agent runs `google-mcp-doctor auth <account>` itself rather than asking
the person to. The command prints the consent URL, tries to open the person's
browser, and waits for the loopback callback, so the person only approves the
consent screen. If no browser appears (for example over SSH or on
a headless host), the agent gives the person the printed URL. One command can
authorize several accounts in turn (`google-mcp-doctor auth a b`, or
`google-mcp-doctor auth` alone for every account that is due). Never run auth
commands in parallel: a second one fails with `Another authorization is in
progress` while the first holds the consent lock. Rerun `google-mcp-doctor`
afterward to confirm.

The same command recovers an expired or revoked token (`invalid_grant`). Name
the account to renew it directly. With no arguments, `google-mcp-doctor auth`
also checks apparently fresh grants by requesting an access token from Google.

## Why it is a peer, not part of a service

Doctor is a **peer** of the services. The dependency direction is one-way and
load-bearing:

- **Doctor knows the services; the services never import doctor.**
- Doctor imports the auth layer (`src/auth`), lib's shared utilities
  (`src/lib/utils`), and stable public surfaces (`@googleapis/*`) only, never
  a service's internals (`src/gmail/*`). Each service's live probe is built
  from `@googleapis/<svc>` + `authorizedClient`, so doctor stays decoupled
  from service churn.

Doctor's knowledge of the services lives in `src/doctor/services.ts` (name, Cloud
API id, scopes, and an optional live probe). The canonical scope list stays
`SCOPES` in `src/auth/config.ts`; `scopeRegistryDrift()` plus a test guard the two
against silent drift.

## Commands

| Command | What it does |
|---|---|
| `google-mcp-doctor` (alias `check`) | Full diagnostic: provisioning, per-account scope coverage + token expiry, live service probes, and one `Next:` action. |
| `google-mcp-doctor status` | Refresh-token countdown table (authorized-at, expires, time-left, state). |
| `google-mcp-doctor auth [<acct>…]` | Browser consent. No args: re-auth missing, expired, due, or rejected grants. `--all`: every roster account. `<acct>`: an email (works with no config) or a roster label. |
| `google-mcp-doctor scopes` | The exact Cloud APIs and OAuth scopes to enable, read from `SCOPES` so they are always version-accurate. |
| `google-mcp-doctor help` | Usage. |

`--no-probe` skips the live service health checks (offline/fast). Dev aliases:
`bun run doctor`, `bun run tokens`, `bun run reauth`.

`auth --port <n>` picks the consent callback port; how the default port is
chosen, and when it falls back, is in
[the auth README](../auth/README.md#the-callback-port).

In the Docker image, `docker compose exec google-mcp google-mcp-doctor status`
reads the container's config volume. Authorize there through the host's setup
page instead of `auth`, whose callback listens on the container's own loopback
([Run in Docker](../host/README.md#run-in-docker)).

## The onboarding flow it drives

1. `doctor` / `doctor scopes` prints the APIs and scopes to enable in Google Cloud
   (the human-only console step) and whether the client secret is in place.
2. The human provisions the OAuth app per [`PROVISIONING.md`](../../PROVISIONING.md)
   and drops `client_secret.json` in `~/.google-mcp/`.
3. `doctor auth you@example.com` runs browser consent and writes the per-account
   token. Zero-config: a bare email is its own account label and login hint.
4. `doctor status` / `doctor check` confirm authorized and reachable.

Interactive prompts are deliberately avoided: an agent drives doctor with args and
reads stdout, so the "which account?" question belongs in the agent's conversation,
not a TUI.

## The accounts roster (optional)

Multi-account features (`auth --all`, `status`, login-hint prefill) read an
optional roster at `<GOOGLE_MCP_DIR>/accounts.json`, kept outside the repo.
`loadAccounts()` in `src/auth/accounts.ts` owns this account identity surface
and shares it with the HTTP host:

```json
[
  { "label": "personal", "email": "you@gmail.com" },
  { "label": "work", "email": "you@company.com" }
]
```

`label` is the `GOOGLE_MCP_ACCOUNT` value and token filename; `email` is the
consent `login_hint`. Single-account `auth <email>` needs no roster. When absent,
the roster is inferred from existing token files. Once the file exists, every
successful `auth` adds its account to it (an existing entry keeps its email),
so the host serves a newly authorized email label without a hand edit.

## How the expiry countdown works

Google reports a fixed refresh-token lifetime in `refresh_token_expires_in`
(seconds). The countdown in `src/auth/status.ts` adds it to the token file's
modification time, which approximates when consent completed. The last 48 hours
count as due soon. Without that field, there is no fixed expiry and age alone
never triggers renewal. The host's setup page reads the same countdown, so both
report the same states.

`status` and `check --no-probe` use local files only. A live `check` flags an
account if a service probe receives `invalid_grant`, even with no fixed expiry.

## Adding a service to doctor's knowledge

Append to `SERVICES` in `src/doctor/services.ts`:
`{ name, api, scopes, implemented, probe? }`. Set `implemented: true` and supply a
`probe` (a cheap read built from that service's `@googleapis/*` client +
`authorizedClient`) once the service is live. Keep the attributed `scopes` in sync
with `src/auth/config.ts`, or the drift test fails.

## Layout

```
src/doctor/
  index.ts      # bin entry + subcommand dispatch
  diagnose.ts   # the `check` diagnostic and `scopes`
  status.ts     # the `status` table over src/auth/status.ts (token countdown, grantedScopes)
  auth.ts       # the `auth` runner (target selection -> runAuthFlow)
  services.ts   # the service registry doctor checks
  browser.ts    # WSL-safe URL opener
```
