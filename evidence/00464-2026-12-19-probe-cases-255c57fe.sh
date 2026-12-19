#!/usr/bin/env bash
# Shows what `google-mcp-doctor check` prints for the Slides probe when the access
# token is rejected, lacks every scope Slides accepts, or carries one accepted scope.
#
# Read-only: each case asks Google's token endpoint for a short-lived access token
# narrowed to the listed scopes (RFC 6749 section 6; the stored grant is unchanged),
# writes it WITHOUT a refresh token into a throwaway config directory, and points
# doctor at that directory. No token value is printed. The throwaway token files are
# removed at the end.
#
# The failure cases run on the first account label only. The presentations-only case
# runs on every label given: Google's token endpoint refuses to narrow a grant to a
# scope the grant does not hold (the "outside the grant" control shows the refusal),
# so a presentations-only token is live proof that the account's stored grant
# includes the presentations scope.
# Usage: probe-cases.sh <checkout> <scratch-dir> <account-label>...
set -u
checkout=$1; scratch=$2; shift 2; first=$1; account=$first
real=${GOOGLE_MCP_DIR:-$HOME/.google-mcp}
cd "$checkout"
redact() { sed -E -e 's#/home/[^/ ]+#~#g' -e "s#$scratch#<scratch>#g" -e 's/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/<address redacted>/g'; }
A=https://www.googleapis.com/auth
echo "# checkout commit: $(git rev-parse HEAD)  date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# account labels: $*  (failure cases on: $first)"

mint() { # mint <case-dir> <space-separated scopes | INVALID>
  REAL=$real ACCOUNT=$account CASE_DIR=$1 SCOPES=$2 node --input-type=module -e '
    import fs from "node:fs";
    const { REAL, ACCOUNT, CASE_DIR, SCOPES } = process.env;
    fs.mkdirSync(`${CASE_DIR}/tokens`, { recursive: true, mode: 0o700 });
    let token;
    if (SCOPES === "INVALID") {
      token = { access_token: "not-a-real-access-token", token_type: "Bearer" };
      console.log("token: a made-up access token string, no refresh token");
    } else {
      const secret = JSON.parse(fs.readFileSync(`${REAL}/client_secret.json`, "utf8"));
      const { client_id, client_secret } = secret.installed ?? secret.web;
      const stored = JSON.parse(fs.readFileSync(`${REAL}/tokens/${ACCOUNT}.json`, "utf8"));
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "refresh_token", client_id, client_secret,
          refresh_token: stored.refresh_token, scope: SCOPES,
        }),
      });
      const body = await res.json();
      if (!res.ok) { console.log(`token endpoint: http ${res.status} ${body.error}: ${body.error_description}`); process.exit(1); }
      token = { access_token: body.access_token, token_type: body.token_type, scope: body.scope };
      console.log(`token endpoint: http ${res.status}; access token scope as Google returned it:`);
      for (const s of body.scope.split(" ").sort()) console.log(`    ${s}`);
      console.log("token file: that access token, no refresh token");
    }
    fs.writeFileSync(`${CASE_DIR}/tokens/${ACCOUNT}.json`, JSON.stringify(token), { mode: 0o600 });
  '
}

run_case() { # run_case <slug> <title> <scopes>
  dir=$scratch/probe-case-$1
  echo
  echo "## case: $2  [account: $account]"
  if mint "$dir" "$3"; then
    echo "\$ GOOGLE_MCP_DIR=<scratch>/probe-case-$1 GOOGLE_MCP_CLIENT_SECRET=~/.google-mcp/client_secret.json bun run src/doctor/index.ts check"
    GOOGLE_MCP_DIR=$dir GOOGLE_MCP_CLIENT_SECRET=$real/client_secret.json bun run src/doctor/index.ts check 2>&1 | redact
    echo "exit code: ${PIPESTATUS[0]}"
  fi
  rm -f "$dir/tokens/$account.json"; rmdir "$dir/tokens" "$dir" 2>/dev/null
}

run_case rejected   "rejected access token (auth failure)" INVALID
run_case no-scope   "valid token carrying no scope Slides accepts (calendar only)" "$A/calendar"
run_case drive      "valid token carrying the drive scope alone, no presentations scope" "$A/drive"
run_case outside    "control: narrowing to a scope outside the stored grant (contacts.readonly)" "$A/contacts.readonly"
for account in "$@"; do
  run_case "slides-$account" "valid token carrying the presentations scope alone" "$A/presentations"
done
echo
echo "# throwaway token files left behind: $(find "$scratch" -path '*probe-case-*' -name '*.json' 2>/dev/null | wc -l)"
