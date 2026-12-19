#!/usr/bin/env bash
# Mutation check for src/slides/methods/create_presentation.
#
#   bash 00407-2026-12-19-slides-create-presentation-af7995d-mutation-check.sh <absolute path to a THROWAWAY checkout of the head, with node_modules>
#
# Applies one small defect at a time to the operation, runs `bun test src/slides`,
# reports whether the suite noticed (killed) or not (survived), and restores the
# file with `git checkout`. Run it only in a checkout you can discard.
set -u
root=${1:?usage: bash 00407-2026-12-19-slides-create-presentation-af7995d-mutation-check.sh <throwaway checkout>}
cd "$root" || exit 2
op=src/slides/methods/create_presentation
echo "head: $(git rev-parse HEAD)"
echo "bun: $(bun --version)"
echo "baseline: $(bun test src/slides 2>&1 | grep -E '^ *[0-9]+ (pass|fail)' | tr -s ' ' | tr '\n' ';')"
echo

killed=0
survived=0
mutant() {
  local id=$1 file=$2 from=$3 to=$4 what=$5
  if ! grep -qF -- "$from" "$file"; then
    echo "$id | NOT APPLIED (pattern absent) | $what"
    return
  fi
  FROM=$from TO=$to perl -0pi -e 's/\Q$ENV{FROM}\E/$ENV{TO}/' "$file"
  local out fails verdict failing
  out=$(bun test src/slides 2>&1)
  fails=$(printf '%s\n' "$out" | grep -E '^ *[0-9]+ fail' | tr -dc '0-9')
  failing=$(printf '%s\n' "$out" | grep -E '^\(fail\)' | sed -E 's/^\(fail\) //; s/ \[[0-9.]+ms\]$//' | paste -sd';' -)
  if [ "${fails:-0}" -gt 0 ]; then
    verdict=KILLED
    killed=$((killed + 1))
  else
    verdict=SURVIVED
    survived=$((survived + 1))
  fi
  echo "$id | $verdict | $what"
  echo "     file: $file"
  echo "     tests failing: ${fails:-0}${failing:+ (}${failing}${failing:+)}"
  git checkout -q -- "$file"
}

mutant M01 $op/handler.ts 'title: args.title, presentationId: args.presentationId' 'title: args.title' \
  'handler stops sending the caller-chosen presentationId'
mutant M02 $op/handler.ts 'requestBody: forGoogle({ title: args.title, presentationId: args.presentationId })' \
  'requestBody: { title: args.title, presentationId: args.presentationId } as never' \
  'handler sends presentationId: undefined instead of omitting the key'
mutant M03 $op/handler.ts 'forGoogle({ title: args.title, presentationId: args.presentationId })' \
  'forGoogle({ title: args.title, presentationId: args.presentationId, locale: "en" })' \
  'handler sends a field the API ignores (locale)'
mutant M04 $op/handler.ts "presentationId: data.presentationId ?? ''" "presentationId: args.presentationId ?? ''" \
  'handler returns the requested ID instead of the ID Google returned'
mutant M05 $op/handler.ts ', title: data.title ?? undefined }' ' }' \
  'handler drops the title from the returned identity'
mutant M06 $op/handler.ts 'title: data.title ?? undefined' 'title: args.title' \
  'handler echoes the requested title instead of the title Google returned'
mutant M07 $op/handler.ts 'return { presentationId' 'return { ...data, presentationId' \
  'handler returns the whole Presentation instead of only the identity'
mutant M08 $op/schema.ts 'input: z.strictObject({' 'input: z.object({' \
  'input stops rejecting unknown fields'
mutant M09 $op/schema.ts "    title: z
      .string()
      .describe(" "    title: z
      .string()
      .optional()
      .describe(" \
  'input title becomes optional'
mutant M10 $op/index.ts 'idempotentHint: false' 'idempotentHint: true' \
  'operation annotated idempotent (the server would replay it after a credential refresh)'
mutant M11 $op/index.ts 'destructiveHint: false' 'destructiveHint: true' \
  'operation annotated destructive'
mutant M12 $op/index.ts 'readOnlyHint: false' 'readOnlyHint: true' \
  'operation annotated read-only'
mutant M13 $op/index.ts 'openWorldHint: false' 'openWorldHint: true' \
  'operation annotated open-world'
mutant M14 $op/index.ts 'rest/v1/presentations/create' 'rest/v1/presentations/get' \
  'source cites a different REST page under the same prefix'
mutant M15 $op/index.ts 'https://developers.google.com/workspace/slides/api/reference/rest/v1/presentations/create' \
  'https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/create_presentation' \
  'source cites an MCP toolset page for a REST method'
mutant M16 src/slides/methods/registry.ts 'export const methods = { create_presentation }' 'export const methods = {}' \
  'method removed from the registry'
mutant M17 $op/handler.ts "presentationId: data.presentationId ?? ''" "presentationId: data.presentationId ?? 'MISSING'" \
  'fallback for a response with no presentationId changes value'

echo
echo "killed: $killed; survived: $survived"
echo "tracked changes left behind: '$(git status --porcelain --untracked-files=no)'"
