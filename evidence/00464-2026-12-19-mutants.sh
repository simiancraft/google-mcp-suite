#!/usr/bin/env bash
# Mutation check: break the change one way at a time in a scratch checkout of the
# head and record which tests notice. Each mutant is reverted before the next.
# Usage: mutants.sh <scratch-checkout-at-head>
set -u
cd "$1"
tests=(src/doctor/services.probe.test.ts src/doctor/services.test.ts src/suite src/host)
run() { env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test "${tests[@]}" 2>&1; }
summary() { grep -E '^\(fail\)|^ *[0-9]+ (pass|fail)$' | sed -E 's/ \[[0-9.]+ms\]$//' | awk '!seen[$0]++'; }
echo "# checkout commit: $(git rev-parse HEAD)  date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# \$ bun test ${tests[*]}"
echo
echo "## baseline (no mutation)"
run | summary
mutant() { # mutant <title> <file> <perl-expression>
  echo
  echo "## mutant: $1"
  perl -0pi -e "$3" "$2"
  if git diff --quiet; then echo "MUTATION DID NOT APPLY"; else git diff -U0 | grep -E '^[+-][^+-]' | sed 's/^/    /'; fi
  out=$(run | summary); printf '%s\n' "$out"
  if printf '%s\n' "$out" | grep -qE '^ *0 fail$'; then
    echo "survived the tests; the other gates on this mutant:"
    bun run typecheck >/dev/null 2>&1; echo "    bun run typecheck -> exit $?"
    bun run lint >/dev/null 2>&1; echo "    bun run lint -> exit $?"
  fi
  git checkout -q -- .
}
mutant "probe asks for a different field mask" src/doctor/services.ts "s/fields: 'title',\n  \}\);\n  return res.data.title \?\? '\(reachable\)';\n\}\n\nconst S/fields: 'presentationId',\n  });\n  return res.data.title ?? '(reachable)';\n}\n\nconst S/"
mutant "probe reads a different presentation id" src/doctor/services.ts "s/1EAYk18WDjIG-zp_0vLm3CsfQh_i8eXc67Jo2O9C6Vuc/1EAYk18WDjIG-zp_0vLm3CsfQh_i8eXc67Jo2O9C6VuX/"
mutant "probe swallows every failure as reachable (sentinel-style)" src/doctor/services.ts "s/  const res = await client.presentations.get\(\{\n    presentationId: SAMPLE_PRESENTATION_ID,\n    fields: 'title',\n  \}\);\n  return res.data.title \?\? '\(reachable\)';/  try {\n    const res = await client.presentations.get({\n      presentationId: SAMPLE_PRESENTATION_ID,\n      fields: 'title',\n    });\n    return res.data.title ?? '(reachable)';\n  } catch {\n    return '(reachable)';\n  }/"
mutant "doctor registry leaves slides planned" src/doctor/services.ts "s/implemented: true,\n    probe: slidesProbe,/implemented: false,/"
mutant "package.json drops the google-mcp-slides bin" package.json "s/    \"google-mcp-slides\": \".\/dist\/slides\/index.js\",\n//"
mutant "package.json points the bin at another file" package.json "s/\"google-mcp-slides\": \".\/dist\/slides\/index.js\"/\"google-mcp-slides\": \".\/dist\/slides\/service.js\"/"
mutant "suite dispatch drops slides" src/suite/dispatch.ts "s/, 'sheets', 'slides'\] as const/, 'sheets'] as const/"
mutant "host registry drops slides" src/host/services.ts "s/  slides: factory\(slides\),\n//"
mutant "host registers a different definition under slides" src/host/services.ts "s/  slides: factory\(slides\),/  slides: factory(sheets),/"
echo
echo "# checkout clean after run: $(git status --porcelain | wc -l) changed files"
