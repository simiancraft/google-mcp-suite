#!/usr/bin/env bash
# Smoke-tests the Slides server over every entry path of one built checkout:
# the bin target, the front-door dispatcher, and the shared HTTP host.
# Usage: smoke.sh <checkout> <account-label> <port>
set -u
checkout=$1; account=$2; port=$3
cd "$checkout"
init='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}'
inited='{"jsonrpc":"2.0","method":"notifications/initialized"}'
list='{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
summarize='
  if .id == 1 then "initialize -> serverInfo \(.result.serverInfo | tojson), protocolVersion \(.result.protocolVersion)"
  elif .id == 2 then "tools/list -> \(.result.tools | length) tools: \(.result.tools | map(.name) | join(", "))"
  else "other -> \(tojson)" end'
toolhash() { jq -cS 'select(.id == 2) | .result.tools' | sha256sum | cut -d' ' -f1; }

echo "# checkout commit: $(git rev-parse HEAD)"
echo "# node: $(node --version)  date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo
echo "## package.json bin entries naming slides"
jq -c '.bin | with_entries(select(.key | test("slides")))' package.json
echo "## dist/slides/index.js"
ls -l dist/slides/index.js | awk '{print $1, $NF}'
head -1 dist/slides/index.js

stdio() {
  echo
  echo "## stdio: GOOGLE_MCP_ACCOUNT=$account $*"
  out=$(printf '%s\n' "$init" "$inited" "$list" | GOOGLE_MCP_ACCOUNT=$account timeout 20 "$@" 2>"$TMPDIR/smoke.err")
  code=$?
  echo "exit code: $code"
  if [ -s "$TMPDIR/smoke.err" ]; then echo "stderr:"; sed 's/^/  /' "$TMPDIR/smoke.err"; fi
  if [ -n "$out" ]; then
    printf '%s\n' "$out" | jq -r "$summarize"
    echo "sha256 of the sorted tools/list result.tools: $(printf '%s\n' "$out" | toolhash)"
  else
    echo "stdout: (empty)"
  fi
}
stdio node dist/slides/index.js
stdio node dist/suite/index.js slides

echo
echo "## HTTP host: node dist/host/index.js --port $port --account $account  (no bearer token configured, loopback only)"
env -u GOOGLE_MCP_HOST_TOKEN -u GOOGLE_MCP_HOST_TOKEN_FILE node dist/host/index.js --port "$port" --account "$account" >"$TMPDIR/host.log" 2>&1 &
hostpid=$!
for _ in $(seq 50); do curl -s -o /dev/null "http://127.0.0.1:$port/" && break; sleep 0.2; done
url="http://127.0.0.1:$port/$account/slides"
hdr=(-H 'content-type: application/json' -H 'accept: application/json, text/event-stream')
body() { sed -n -e 's/^data: //p' -e t -e '/^{/p'; }
echo "POST /$account/slides initialize"
resp=$(curl -s -D "$TMPDIR/h1" "${hdr[@]}" --data "$init" "$url")
echo "http status: $(head -1 "$TMPDIR/h1" | tr -d '\r')"
sid=$(grep -i '^mcp-session-id:' "$TMPDIR/h1" | awk '{print $2}' | tr -d '\r')
if [ -n "$sid" ]; then
  printf '%s\n' "$resp" | body | jq -r "$summarize"
  curl -s -o /dev/null -w 'POST notifications/initialized -> http %{http_code}\n' "${hdr[@]}" -H "mcp-session-id: $sid" -H 'mcp-protocol-version: 2025-06-18' --data "$inited" "$url"
  resp2=$(curl -s -w '\n%{http_code}' "${hdr[@]}" -H "mcp-session-id: $sid" -H 'mcp-protocol-version: 2025-06-18' --data "$list" "$url")
  echo "POST tools/list -> http $(printf '%s' "$resp2" | tail -1)"
  printf '%s\n' "$resp2" | body | jq -r "$summarize"
  echo "sha256 of the sorted tools/list result.tools: $(printf '%s\n' "$resp2" | body | toolhash)"
else
  echo "response body: $resp"
fi
echo "control, POST /$account/gmail initialize -> http $(curl -s -o /dev/null -w '%{http_code}' "${hdr[@]}" --data "$init" "http://127.0.0.1:$port/$account/gmail")"
kill "$hostpid"; wait "$hostpid" 2>/dev/null
echo "host stopped; listeners left on port $port: $(ss -ltn | grep -c ":$port ")"
echo "host log:"; sed 's/^/  /' "$TMPDIR/host.log"
