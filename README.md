<h1 align="center">google-mcp-suite</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/google-mcp-suite"><img src="https://img.shields.io/npm/v/google-mcp-suite.svg" alt="npm" /></a>
  &nbsp;
  <a href="https://github.com/simiancraft/google-mcp-suite/actions/workflows/ci.yml"><img src="https://github.com/simiancraft/google-mcp-suite/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  &nbsp;
  <a href="https://codecov.io/gh/simiancraft/google-mcp-suite"><img src="https://codecov.io/gh/simiancraft/google-mcp-suite/branch/main/graph/badge.svg" alt="codecov" /></a>
  &nbsp;
  <a href="https://securityscorecards.dev/viewer/?uri=github.com/simiancraft/google-mcp-suite"><img src="https://api.securityscorecards.dev/projects/github.com/simiancraft/google-mcp-suite/badge" alt="OpenSSF Scorecard" /></a>
  &nbsp;
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-yellow.svg" alt="License: MIT" /></a>
</p>

<p align="center">
  <strong>Google Workspace MCP servers you can read in an afternoon, one per service.</strong><br />
  The curated <a href="https://modelcontextprotocol.io/">MCP</a> toolset plus the broader REST surface for Gmail, Google Calendar, Google Drive, Google Docs, and Google Sheets, one server per service per account: <strong>325<!-- count:suite.operations --> self-describing operations</strong> across five Google services, so an AI agent (Claude, Cursor, or any MCP client) can do (nearly) anything your accounts can, on several accounts at once, and never on the wrong one. Every operation cites its Google reference page and validates input and output; test coverage is pinned at 100%.
</p>

<p align="center">
  <img src=".github/assets/gmail.svg" height="44" alt="Gmail" title="Gmail" />
  &nbsp;&nbsp;&nbsp;
  <img src=".github/assets/calendar.svg" height="44" alt="Calendar" title="Calendar" />
  &nbsp;&nbsp;&nbsp;
  <img src=".github/assets/sheets.svg" height="44" alt="Sheets" title="Sheets" />
  &nbsp;&nbsp;&nbsp;
  <img src=".github/assets/docs.svg" height="44" alt="Docs" title="Docs" />
  &nbsp;&nbsp;&nbsp;
  <img src=".github/assets/drive.svg" height="44" alt="Drive" title="Drive" />
</p>

<p align="center">
  <sub><strong>325<!-- count:suite.operations --> operations</strong> ship today: <strong>Gmail</strong> (<a href="./src/gmail/CAPABILITIES.md">76<!-- count:gmail.operations --></a>), <strong>Calendar</strong> (<a href="./src/calendar/CAPABILITIES.md">39<!-- count:calendar.operations --></a>), <strong>Sheets</strong> (<a href="./src/sheets/CAPABILITIES.md">91<!-- count:sheets.operations --></a>), <strong>Docs</strong> (<a href="./src/docs/CAPABILITIES.md">58<!-- count:docs.operations --></a>), and <strong>Drive</strong> (<a href="./src/drive/CAPABILITIES.md">56<!-- count:drive.operations --></a>).</sub>
</p>

<p align="center"><sub><strong>Replacing a built-in connector?</strong> Hand your agent <a href="./ADOPTING.md">ADOPTING.md</a>: the playbook to adopt, supersede, verify, and decommission.</sub></p>

Starting **February 1, 2027**, external AI agents must use Google Workspace MCP servers or `gwscli` to obtain Workspace data. [Check whether your agent can use this suite’s REST access](./ADOPTING.md#check-who-runs-the-agent).

## What it does

Point an AI agent at your Google accounts and let it do the work: triage and send mail, run your calendars, read and write your spreadsheets, draft and edit documents, and manage your files and shared drives. The end goal is an agent that operates your accounts and hands you results.

The design has two internal concepts and nothing else:

1. An **operation** is a folder of `schema.ts` + `handler.ts` + `index.ts` + `handler.test.ts`, conforming to one `operation()` shape.
2. A **server function**, `server(...)`, wires those operations into a running MCP server.

That is the whole surface. Read one operation folder and you understand all of them.

- **REST plus MCP in one surface.** Each service merges a registry of curated MCP tools with a registry of REST methods. Gmail ships with [76<!-- count:gmail.operations --> operations](./src/gmail/CAPABILITIES.md) (30<!-- count:gmail.tools --> curated MCP tools plus 46<!-- count:gmail.methods --> REST methods), Calendar with [39<!-- count:calendar.operations -->](./src/calendar/CAPABILITIES.md) (8<!-- count:calendar.tools --> plus 31<!-- count:calendar.methods -->), Drive with [56<!-- count:drive.operations -->](./src/drive/CAPABILITIES.md) (13<!-- count:drive.tools --> plus 43<!-- count:drive.methods -->), Sheets with [91<!-- count:sheets.operations -->](./src/sheets/CAPABILITIES.md) (9<!-- count:sheets.tools --> plus 82<!-- count:sheets.methods -->), and Docs with [58<!-- count:docs.operations -->](./src/docs/CAPABILITIES.md) (1<!-- count:docs.tools --> plus 57<!-- count:docs.methods -->). The split is explained in [MCP, and then some](#mcp-and-then-some).
- **The folder tree mirrors Google's docs.** A Google tools-list reference page becomes a `tools/` folder; a Google REST method reference page becomes a `methods/` folder. If you can find the operation in Google's docs, you can find it in this repo.

| Google's reference page | This repo's folder |
|---|---|
| A tools-list page (curated MCP toolset) | `tools/<operation>/` |
| A REST method reference page | `methods/<operation>/` |

- **Multiple accounts, in parallel.** Identity is bound to a running instance, not passed per call, so an agent can act across your accounts at once and cannot act on the wrong one.
- **Siloed by design.** Each service runs as its own independent server in its own lane; the orchestrating agent is the single thing that coordinates them.
- **Strict by construction.** Input and output schemas are validated on every call, vocabulary is sourced from Google's own docs, types are strict (NodeNext ESM, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`), and coverage is pinned at 100% in `bunfig.toml`.

One package, one version: everything compiles into `google-mcp-suite`, which ships a bin per service (`google-mcp-gmail`, `google-mcp-calendar`, `google-mcp-sheets`, `google-mcp-docs`, and `google-mcp-drive` today) plus the `google-mcp-doctor` setup CLI and `google-mcp-host`, which serves every service for every account from one Streamable HTTP process. A `google-mcp-suite` front-door bin dispatches to any of them (`npx google-mcp-suite gmail`, `npx google-mcp-suite host`), which is also what lets MCP registries launch the suite from its package name alone.

## MCP, and then some

This is an MCP server, and deliberately more than one. Google publishes an MCP toolset for some services, but that toolset is a small slice of what each API can do; you cannot fully instrument an account with it alone. Calendar makes the gap concrete. This server implements [8<!-- count:calendar.tools --> of Google's 9 Calendar tools](./src/calendar/COVERAGE.md) and adds 31<!-- count:calendar.methods --> REST methods. The goal here is to **fully empower an agent across several Google accounts and services**, so the suite combines two sources under one wire protocol.

- **`tools/`** mirrors Google's **MCP toolset** reference, verbatim.
- **`methods/`** covers the broader **REST** reference, the operations the MCP toolset omits.

The split is Google's own (its MCP reference and its REST reference are separate trees); we keep it on disk on purpose and unify it operationally (one `Operation` type, one merged wire surface where everything is an MCP tool). The breadth of [the operation list](./src/gmail/CAPABILITIES.md) is the evidence that MCP alone is not enough for real work. Docs combines the MCP tool `read_doc` with 57<!-- count:docs.methods --> REST methods. Sheets merges both registries and currently ships [91<!-- count:sheets.operations --> operations](./src/sheets/CAPABILITIES.md): 9<!-- count:sheets.tools --> from the GA toolset and 82<!-- count:sheets.methods --> from the REST reference. Keeping the two sourced surfaces separate also makes each new operation a bounded, documentation-driven unit of work; the recipe is in [EXTENDING.md](./EXTENDING.md).

## Quickstart

One thing first: a Google Cloud OAuth client (roughly ten minutes of console clicks, once; the friction is Google's, not ours). [PROVISIONING.md](./PROVISIONING.md) walks every click, and `doctor` tells you which step you are on.

**Driving this with an agent?** Hand it [ADOPTING.md](./ADOPTING.md): the literal adopt, supersede-the-built-ins, verify, and decommission playbook, with a hand-off prompt to paste.

```sh
npm install -g google-mcp-suite

google-mcp-doctor scopes                      # the exact APIs + scopes to enable in Google Cloud
google-mcp-doctor auth personal@example.com   # browser consent; writes the account token
google-mcp-doctor auth work@example.com       # once per account
google-mcp-doctor                             # provisioned, authorized, reachable?
```

An agent runs these `google-mcp-doctor auth` commands itself, and the person
only approves consent; see [Agents run this](./src/doctor/README.md#agents-run-this).

Then point your MCP client at the servers, one instance per service per account:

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
    },
    "calendar-personal": {
      "command": "google-mcp-calendar",
      "env": { "GOOGLE_MCP_ACCOUNT": "personal@example.com" }
    },
    "calendar-work": {
      "command": "google-mcp-calendar",
      "env": { "GOOGLE_MCP_ACCOUNT": "work@example.com" }
    },
    "sheets-work": {
      "command": "google-mcp-sheets",
      "env": { "GOOGLE_MCP_ACCOUNT": "work@example.com" }
    },
    "docs-work": {
      "command": "google-mcp-docs",
      "env": { "GOOGLE_MCP_ACCOUNT": "work@example.com" }
    },
    "drive-work": {
      "command": "google-mcp-drive",
      "env": { "GOOGLE_MCP_ACCOUNT": "work@example.com" }
    }
  }
}
```

The `GOOGLE_MCP_ACCOUNT` value must be the same string `doctor auth` was given;
a bare email is its own account label. For short aliases (`personal`, `work`)
write the optional roster first, as [ADOPTING.md](./ADOPTING.md) step 3 does.

### Or install from a link

With an account authorized, each link below registers one stdio instance in
VS Code or Cursor. The entry runs `npx -y google-mcp-suite <service>`, so it
needs no global install (`npx google-mcp-suite doctor auth <email>` authorizes
the same way).

| Service | VS Code | Cursor |
|---|---|---|
| **Gmail** | [![Install Gmail in VS Code](https://img.shields.io/badge/VS_Code-Install-0098FF?style=flat-square)](https://vscode.dev/redirect/mcp/install?name=google-mcp-gmail&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22google-mcp-suite%22%2C%22gmail%22%5D%2C%22env%22%3A%7B%22GOOGLE_MCP_ACCOUNT%22%3A%22%24%7Binput%3Agoogle_mcp_gmail_account%7D%22%7D%7D&inputs=%5B%7B%22type%22%3A%22promptString%22%2C%22id%22%3A%22google_mcp_gmail_account%22%2C%22description%22%3A%22Google%20account%20label%20given%20to%20google-mcp-doctor%20auth%22%7D%5D) | [![Install Gmail in Cursor](https://img.shields.io/badge/Cursor-Install-000000?style=flat-square)](https://cursor.com/install-mcp?name=google-mcp-gmail&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImdvb2dsZS1tY3Atc3VpdGUiLCJnbWFpbCJdLCJlbnYiOnsiR09PR0xFX01DUF9BQ0NPVU5UIjoieW91QGV4YW1wbGUuY29tIn19) |
| **Calendar** | [![Install Calendar in VS Code](https://img.shields.io/badge/VS_Code-Install-0098FF?style=flat-square)](https://vscode.dev/redirect/mcp/install?name=google-mcp-calendar&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22google-mcp-suite%22%2C%22calendar%22%5D%2C%22env%22%3A%7B%22GOOGLE_MCP_ACCOUNT%22%3A%22%24%7Binput%3Agoogle_mcp_calendar_account%7D%22%7D%7D&inputs=%5B%7B%22type%22%3A%22promptString%22%2C%22id%22%3A%22google_mcp_calendar_account%22%2C%22description%22%3A%22Google%20account%20label%20given%20to%20google-mcp-doctor%20auth%22%7D%5D) | [![Install Calendar in Cursor](https://img.shields.io/badge/Cursor-Install-000000?style=flat-square)](https://cursor.com/install-mcp?name=google-mcp-calendar&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImdvb2dsZS1tY3Atc3VpdGUiLCJjYWxlbmRhciJdLCJlbnYiOnsiR09PR0xFX01DUF9BQ0NPVU5UIjoieW91QGV4YW1wbGUuY29tIn19) |
| **Drive** | [![Install Drive in VS Code](https://img.shields.io/badge/VS_Code-Install-0098FF?style=flat-square)](https://vscode.dev/redirect/mcp/install?name=google-mcp-drive&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22google-mcp-suite%22%2C%22drive%22%5D%2C%22env%22%3A%7B%22GOOGLE_MCP_ACCOUNT%22%3A%22%24%7Binput%3Agoogle_mcp_drive_account%7D%22%7D%7D&inputs=%5B%7B%22type%22%3A%22promptString%22%2C%22id%22%3A%22google_mcp_drive_account%22%2C%22description%22%3A%22Google%20account%20label%20given%20to%20google-mcp-doctor%20auth%22%7D%5D) | [![Install Drive in Cursor](https://img.shields.io/badge/Cursor-Install-000000?style=flat-square)](https://cursor.com/install-mcp?name=google-mcp-drive&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImdvb2dsZS1tY3Atc3VpdGUiLCJkcml2ZSJdLCJlbnYiOnsiR09PR0xFX01DUF9BQ0NPVU5UIjoieW91QGV4YW1wbGUuY29tIn19) |
| **Docs** | [![Install Docs in VS Code](https://img.shields.io/badge/VS_Code-Install-0098FF?style=flat-square)](https://vscode.dev/redirect/mcp/install?name=google-mcp-docs&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22google-mcp-suite%22%2C%22docs%22%5D%2C%22env%22%3A%7B%22GOOGLE_MCP_ACCOUNT%22%3A%22%24%7Binput%3Agoogle_mcp_docs_account%7D%22%7D%7D&inputs=%5B%7B%22type%22%3A%22promptString%22%2C%22id%22%3A%22google_mcp_docs_account%22%2C%22description%22%3A%22Google%20account%20label%20given%20to%20google-mcp-doctor%20auth%22%7D%5D) | [![Install Docs in Cursor](https://img.shields.io/badge/Cursor-Install-000000?style=flat-square)](https://cursor.com/install-mcp?name=google-mcp-docs&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImdvb2dsZS1tY3Atc3VpdGUiLCJkb2NzIl0sImVudiI6eyJHT09HTEVfTUNQX0FDQ09VTlQiOiJ5b3VAZXhhbXBsZS5jb20ifX0%3D) |
| **Sheets** | [![Install Sheets in VS Code](https://img.shields.io/badge/VS_Code-Install-0098FF?style=flat-square)](https://vscode.dev/redirect/mcp/install?name=google-mcp-sheets&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22google-mcp-suite%22%2C%22sheets%22%5D%2C%22env%22%3A%7B%22GOOGLE_MCP_ACCOUNT%22%3A%22%24%7Binput%3Agoogle_mcp_sheets_account%7D%22%7D%7D&inputs=%5B%7B%22type%22%3A%22promptString%22%2C%22id%22%3A%22google_mcp_sheets_account%22%2C%22description%22%3A%22Google%20account%20label%20given%20to%20google-mcp-doctor%20auth%22%7D%5D) | [![Install Sheets in Cursor](https://img.shields.io/badge/Cursor-Install-000000?style=flat-square)](https://cursor.com/install-mcp?name=google-mcp-sheets&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImdvb2dsZS1tY3Atc3VpdGUiLCJzaGVldHMiXSwiZW52Ijp7IkdPT0dMRV9NQ1BfQUNDT1VOVCI6InlvdUBleGFtcGxlLmNvbSJ9fQ%3D%3D) |
| **Slides** | [![Install Slides in VS Code](https://img.shields.io/badge/VS_Code-Install-0098FF?style=flat-square)](https://vscode.dev/redirect/mcp/install?name=google-mcp-slides&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22google-mcp-suite%22%2C%22slides%22%5D%2C%22env%22%3A%7B%22GOOGLE_MCP_ACCOUNT%22%3A%22%24%7Binput%3Agoogle_mcp_slides_account%7D%22%7D%7D&inputs=%5B%7B%22type%22%3A%22promptString%22%2C%22id%22%3A%22google_mcp_slides_account%22%2C%22description%22%3A%22Google%20account%20label%20given%20to%20google-mcp-doctor%20auth%22%7D%5D) | [![Install Slides in Cursor](https://img.shields.io/badge/Cursor-Install-000000?style=flat-square)](https://cursor.com/install-mcp?name=google-mcp-slides&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImdvb2dsZS1tY3Atc3VpdGUiLCJzbGlkZXMiXSwiZW52Ijp7IkdPT0dMRV9NQ1BfQUNDT1VOVCI6InlvdUBleGFtcGxlLmNvbSJ9fQ%3D%3D) |

VS Code prompts for the account label and remembers the answer under the
service's own input (`google_mcp_gmail_account`, `google_mcp_drive_account`,
and so on), so each service can name a different account. Cursor has no
prompt: its entry carries the placeholder `you@example.com`, so replace that
with the label `doctor auth` was given before you enable the server. A link
registers one account; for another, copy the entry under a second name with
that account's label. In VS Code, write the label in place of the
`${input:...}` reference, because VS Code fills its remembered answer into
every entry that names the same input.

### Or one shared host

Stdio is fine for one client. Each stdio entry above is a process per client
session, so on a machine running several agents at once (or a client that
spawns MCP servers per thread and never closes them), that multiplies into
hundreds of idle Node processes.
`google-mcp-host` serves every service for every roster account from one
process over MCP's Streamable HTTP transport; each client connection is its
own session, bound to the account in the path:

```sh
google-mcp-host                     # http://127.0.0.1:8765/<account>/<service>
```

```json
{
  "mcpServers": {
    "gmail-personal": { "url": "http://127.0.0.1:8765/personal/gmail" },
    "calendar-work": { "url": "http://127.0.0.1:8765/work/calendar" }
  }
}
```

Remove each old stdio entry before registering its URL: one name, one transport.
Same operations, same instructions, same instance names; only the process
count changes. Loopback-only by default, with an optional bearer token and idle
session reaping; supervisor templates, the liveness probe, per-client tokens,
and session semantics are in [src/host/README.md](./src/host/README.md).
`google-mcp-host --setup` adds a browser page, on its own loopback port, that
installs the OAuth client and authorizes accounts
([Browser setup](./src/host/README.md#browser-setup)).

In Docker, the repository's `docker-compose.yml` runs the host from
`ghcr.io/simiancraft/google-mcp-suite` with both ports on `127.0.0.1` and the
setup page on:

```sh
(umask 077; openssl rand -hex 32 > host-token)
docker compose up -d     # then open http://127.0.0.1:8766/; the login code is in `docker compose logs`
```

The image, its volume, and remote boxes are covered in
[Run in Docker](./src/host/README.md#run-in-docker).

Then ask your agent for something no single-account tool can do:

> Find a free 30-minute window next week that works across my work and personal calendars, book it on the work calendar with a Meet link, email the invite summary to my personal address, and log the booking in my scheduling spreadsheet.

## Layout

```
src/
  auth/      # shared OAuth: one client secret, per-account tokens
  lib/       # the two MCP primitives: operation() + server()
  suite/     # google-mcp-suite: the front-door bin; dispatches to a service, doctor, or host
  host/      # google-mcp-host: every service, every account, one Streamable HTTP process
  doctor/    # google-mcp-doctor: provisioning + auth-health CLI
  gmail/     # the Gmail server (reference/canary); new services mirror its shape
  calendar/  # the Calendar server; same shape
  sheets/    # the Sheets server; MCP tool and REST method registries
  docs/      # the Docs server with read_doc and REST methods
  drive/     # the Drive server; same shape (MCP toolset + REST methods)
```

One package, one version. `auth`, `lib`, `doctor`, and each service are folders in one `src/` and compile to a single published package.

- **`src/auth`** owns authentication. A service imports it and calls `authorizedClient(account)` to get an authenticated Google client.
- **`src/lib`** owns the protocol with two primitives: `operation()` (a typed definition every operation conforms to) and `server()` (turns a service's definition into a running stdio MCP server; `createServer()` underneath it is what the host builds per session). A service never reimplements the MCP server.
- **`src/doctor`** is the setup and health CLI; it knows the services, never the other way around. See [its README](./src/doctor/README.md).
- **`src/host`** is the shared Streamable HTTP host: one process, every service, every account, one session per client. It knows the services the same way doctor does. See [its README](./src/host/README.md).
- **`src/<service>`** is a server: `service.ts` (the definition) and `index.ts` (the stdio bootstrap) plus a folder per operation under `tools/` (MCP-sourced verbs) and `methods/` (REST-sourced verbs), each holding `schema.ts` + `handler.ts` + `index.ts` + `handler.test.ts`; shared zod nouns live in `entities/` and projections in `lib/`.

## The multi-account model

- **One OAuth app.** A single Google Cloud OAuth client (`client_secret`) is shared across every service.
- **One token per account.** Each account is authorized once, granted the full scope union for all services. Tokens are stored per account, outside the repo. The account name is a label you choose at `doctor auth` time; an email address or a short alias (`work`, `personal`) both work, and the alias form keeps your MCP config readable.
- **Identity by instance.** A running server is bound to one account via the `GOOGLE_MCP_ACCOUNT` environment variable. To command three accounts, you run three instances of a service, each with a different `GOOGLE_MCP_ACCOUNT`. There is no per-call account argument, so a server cannot act on the wrong account. The shared host keeps the same rule per session: the account is the first segment of the session's URL path.

## Auth setup

Authorization is a one-time, per-account browser consent flow.

1. Create a Google Cloud project, enable the APIs you need (Gmail, Calendar, Sheets, ...), and create an **OAuth client** (Desktop app). Download the client secret JSON.
2. Place the client secret JSON at `~/.google-mcp/client_secret.json` (override knobs in [src/auth's README](./src/auth/README.md)).
3. Authorize each account once; this opens a browser consent flow and stores that account's token.
4. Run a service with `GOOGLE_MCP_ACCOUNT=<account>` to act as that account.

The [`google-mcp-doctor`](./src/doctor/README.md) CLI drives all of it except the console clicks: `doctor scopes` prints the APIs and scopes to enable, `doctor auth <email>` runs the consent flow and writes the token, and `doctor` / `doctor status` confirm every account is authorized and reachable.

Credentials never live in the repo. Tokens and the client secret live in the ignored `~/.google-mcp/` config directory, and `.gitignore` also blocks common credential filenames.

Gmail reads and writes local files by path (compose `attachments`, the `path` of `insert_message` and `import_message`, and `download_attachment`'s `savePath`), and Drive's `create_file_from_path` and `update_file_from_path` read one and `export_file`, `download_file`, and `get_operation` write one. Those paths never reach the config directory, the client secret, or a `GOOGLE_MCP_TOKEN` file; set `GOOGLE_MCP_FILES_DIR` to confine them to one directory ([src/auth's README](./src/auth/README.md#file-paths)).

For the full, step-by-step Google Cloud walkthrough (enabling APIs, declaring scopes, consent-screen and test-user setup, and what an agent can automate), see [PROVISIONING.md](./PROVISIONING.md).

## Development

```sh
bun install
bun run check     # lint-fix, build, package check, typecheck, test, and knip
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the full task list, [AGENTS.md](./AGENTS.md) for the per-service pattern, [EXTENDING.md](./EXTENDING.md) for the add-a-service recipe, [ADDING-A-SERVICE.md](./ADDING-A-SERVICE.md) for the end-to-end service playbook, and [CHANGELOG.md](./CHANGELOG.md) for release history.

## Services

| Service | Status | Operations |
|---|---|---|
| **Gmail** | ✅ Implemented | [76<!-- count:gmail.operations --> operations](./src/gmail/CAPABILITIES.md): threads, messages, drafts with inline attachments and optional Gmail signatures, labels, filters, attachments, account settings, sending identities, forwarding destinations, history, S/MIME, CSE, and message import |
| **Calendar** | ✅ Implemented | [39<!-- count:calendar.operations --> operations](./src/calendar/CAPABILITIES.md): events, resumable event reads, change notifications (events, the calendar list, sharing, and settings), calendars, sharing, free/busy, meeting-time suggestions |
| **Sheets** | ✅ Implemented | [91<!-- count:sheets.operations --> operations](./src/sheets/CAPABILITIES.md): spreadsheets, comments and replies, values, batch and data-filter reads/writes, developer metadata, sheet management, dimension layout and groups, named ranges, formatting, banding and borders, cell content and merges, sorting, filters, data transformations, conditional format rules, data validation, protected ranges, every ordinary-grid chart family, slicers, embedded-object layout, Google's read tool `get_spreadsheet`, its raw batch tool `update_spreadsheet`, its range tools `get_values`, `update_values`, and `update_formulas`, its `append_values` and `batch_clear_values` tools, and its structural tools `insert_dimension` and `copy_sheet_to_another_spreadsheet` |
| **Docs** | ✅ Implemented | [58<!-- count:docs.operations --> operations](./src/docs/CAPABILITIES.md): document reads with optional comments, selectable suggestion views, and suggestion threads, suggestion decisions, document creation, anchored comments, replies, post edits, thread deletion, tab management, dropdown definitions and chips, [writes to selected tabs](./src/docs/README.md#capabilities), [revision controls](./src/docs/README.md#write-modes-and-revision-controls) for curated edits, text editing and styling, document and section layout, tables, named ranges, headers and footers, page breaks, footnotes, date elements, smart chips, and images |
| **Drive** | ✅ Implemented | [56<!-- count:drive.operations --> operations](./src/drive/CAPABILITIES.md): files, search, content, sharing, comments, revisions, shared drives, the changes feed, change notifications, uploads from a local path, and exports and long-running downloads to a local path |

Gmail is the reference (canary) implementation. Calendar was its first replication. Sheets, Drive, and Docs follow the same pattern.

---

<p align="center">
  <a href="https://github.com/simiancraft/google-mcp-suite" title="google-mcp-suite on GitHub"><img src=".github/assets/github.svg" height="18" alt="GitHub" /></a>
  &nbsp;&nbsp;&nbsp;
  <a href="https://x.com/5imian" title="Jesse Harlin on X"><img src=".github/assets/x.svg" height="16" alt="X" /></a>
  &nbsp;&nbsp;&nbsp;
  <a href="https://ko-fi.com/the_simian0604" title="Tip on Ko-fi"><img src=".github/assets/coffee.svg" height="18" alt="Ko-fi" /></a>
</p>

<p align="center"><sub><a href="./LICENSE">MIT</a>. Google product names are used nominatively; see <a href="./NOTICE.md">NOTICE.md</a>; not affiliated with Google LLC. Crafted with care by <a href="https://simiancraft.com"><img src=".github/assets/simiancraft.svg" height="12" alt="" />&nbsp;Simiancraft</a>.</sub></p>
