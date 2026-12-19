# Installing google-mcp-suite (for AI agents)

You are installing a suite of Google MCP servers: Gmail, Calendar, Drive,
Sheets, and Docs, one stdio server per service per Google account. Identity is
bound at startup via the `GOOGLE_MCP_ACCOUNT` environment variable; there is no
per-call account parameter.

**Cloud-sandboxed agents (Google Jules and similar) are out of scope**: the
suite runs on the machine where the human consented, and OAuth credentials
must never enter a cloud VM.

The full agent playbook, including superseding a client's built-in Google
connectors and a clean decommission, is
[ADOPTING.md](https://github.com/simiancraft/google-mcp-suite/blob/main/ADOPTING.md).
The condensed path:

## 1. Install

```sh
npm install -g google-mcp-suite
```

Requires Node >= 22. Bins: `google-mcp-gmail`, `google-mcp-calendar`,
`google-mcp-drive`, `google-mcp-sheets`, `google-mcp-docs`, and the
`google-mcp-doctor` setup CLI.

Without a global install, `npx -y google-mcp-suite <name>` runs the same
programs: `<name>` is a service (`gmail`, `calendar`, `drive`, `docs`,
`sheets`), `doctor`, or `host`, so
`npx -y google-mcp-suite doctor auth you@example.com` equals
`google-mcp-doctor auth you@example.com`. An entry installed from the MCP
registry launches this way.

## 2. Provision and authorize (human-in-the-loop)

The suite ships no Google credentials: each install uses its own Google Cloud
OAuth client. Creating it is a one-time task in the Google Cloud console
(about ten minutes), and it is the human's: Google offers no API to create a
Desktop OAuth client or to declare its scopes. Run `google-mcp-doctor scopes`
first; it prints the APIs to enable and the scopes to declare. Then take the
human through these steps in order
([PROVISIONING.md](https://github.com/simiancraft/google-mcp-suite/blob/main/PROVISIONING.md)
has every click, and the traps):

1. **Project.** At <https://console.cloud.google.com>, select or create a
   project. The Workspace APIs used here need no billing account.
2. **APIs.** Under *APIs & Services > Library*, enable each API that
   `google-mcp-doctor scopes` printed (`gcloud services enable <ids>` does the
   same, if `gcloud` is installed and signed in).
3. **Consent screen.** Under *Google Auth Platform*, set the app name and the
   contact emails, and choose the **External** audience (a Workspace
   organization serving only its own users may choose **Internal**, and then
   skips step 5).
4. **Scopes.** Under *Google Auth Platform > Data access*, click **Add or
   remove scopes**, paste every scope `google-mcp-doctor scopes` printed into
   the **Manually add scopes** box, then click **Add to table**, **Update**,
   and finally **Save** on the page itself. Without that last **Save** the
   scopes are discarded with no warning.
5. **Test users.** Under *Google Auth Platform > Audience*, leave the
   publishing status at **Testing** and add every Google account that will be
   authorized as a test user. Do not publish the app; publishing starts
   Google's verification of the restricted Gmail and Drive scopes.
6. **OAuth client.** Every account on the machine shares one client, saved at
   `~/.google-mcp/client_secret.json`, and each saved token works only with
   the client it was issued against. Check for an installed one first:

   ```sh
   ls -l ~/.google-mcp/client_secret.json
   ```

   If the file exists, reuse it and skip this step; steps 1 to 5 then belong
   in that client's project, which its `project_id` field names. Otherwise,
   under *APIs & Services > Credentials* (new: *Google Auth Platform >
   Clients*), choose **Create credentials > OAuth client ID** with application
   type **Desktop app**, then **Download JSON** and install it without
   overwriting anything:

   ```sh
   mkdir -p ~/.google-mcp
   mv -n ~/Downloads/client_secret_*.json ~/.google-mcp/client_secret.json
   chmod 600 ~/.google-mcp/client_secret.json
   ```

   Replace an installed client only on purpose, such as when its project is
   gone. Every saved token stops working once its client is replaced, so
   after moving the new file over the old one, run `google-mcp-doctor auth`
   for every account again.

Then authorize each account and check the result:

```sh
google-mcp-doctor auth you@example.com   # browser consent; writes the account token
google-mcp-doctor                        # provisioned, authorized, reachable?
```

An agent runs these `google-mcp-doctor auth` commands itself, and the person
only approves consent; see [Agents run this](https://github.com/simiancraft/google-mcp-suite/blob/main/src/doctor/README.md#agents-run-this).
In Testing, consent shows "Google hasn't verified this app": the person clicks
**Advanced**, then **Go to (app) (unsafe)**. A Testing refresh token expires
seven days after issue, so `google-mcp-doctor auth` is repeated weekly;
`google-mcp-doctor status` shows the countdown.

## 3. Configure your MCP client

One instance per service per account, named `<service>-<account>`:

```json
{
  "mcpServers": {
    "gmail-personal": {
      "command": "google-mcp-gmail",
      "env": { "GOOGLE_MCP_ACCOUNT": "personal" }
    },
    "calendar-personal": {
      "command": "google-mcp-calendar",
      "env": { "GOOGLE_MCP_ACCOUNT": "personal" }
    }
  }
}
```

With no global install, the same entry is `"command": "npx"` with
`"args": ["-y", "google-mcp-suite", "gmail"]`.

For Claude Code, register with `claude mcp add --scope user <name> --env
GOOGLE_MCP_ACCOUNT=<account> -- <bin>`; for OpenAI Codex CLI, `codex mcp add
<name> --env GOOGLE_MCP_ACCOUNT=<account> -- <bin>`.

If several agents or sessions share the machine, run `google-mcp-host` once
instead (one process, every service, every account) and register each
`<service>-<account>` name by URL: `http://127.0.0.1:8765/<account>/<service>`
after removing the old stdio entry. For a token-protected host, use
`claude mcp add --scope user --transport http <name> <url> --header "Authorization: Bearer <secret>"`
or `codex mcp add <name> --url <url> --bearer-token-env-var GOOGLE_MCP_HOST_TOKEN`. See
[ADOPTING.md](https://github.com/simiancraft/google-mcp-suite/blob/main/ADOPTING.md)
for every client's path and for superseding a client's first-party Google
surface (claude.ai connectors, OpenAI-curated plugins, Gemini's Workspace
extension).

For supervisor templates, liveness probes, transport replacement, tokens, and sessions, follow the [shared-host setup guide](https://github.com/simiancraft/google-mcp-suite/blob/main/src/host/README.md#run-as-a-user-service).

To run the host in Docker instead, use the repository's `docker-compose.yml`
([Run in Docker](https://github.com/simiancraft/google-mcp-suite/blob/main/src/host/README.md#run-in-docker)):
both ports stay on `127.0.0.1`, and the human authorizes accounts from the
setup page at `http://127.0.0.1:8766/`. Never publish either port on another
interface; that is the human's decision.

## 4. Verify

Restart the client, confirm each `<service>-<account>` server connects, and
call one read-only tool per service (Gmail `list_labels`, Calendar
`list_calendars`). `google-mcp-doctor` diagnoses any failure.
