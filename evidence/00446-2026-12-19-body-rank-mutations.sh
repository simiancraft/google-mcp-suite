#!/usr/bin/env bash
# Mutations of the file-part rule, the two-rank body walk, and the stored-body choice in
# src/gmail/lib/message.ts. Each is applied to a clean checkout, the Gmail tests are run, and
# the file is restored. A mutation that the tests do not catch prints SURVIVED.
# Usage: body-rank-mutations.sh <checkout at the head, installed>
cd "$1" || exit 2
target=src/gmail/lib/message.ts
echo "head: $(git rev-parse HEAD)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
echo "bun: $(bun --version)"
echo "tests per mutation: bun test src/gmail"
mutate() { # name, python expression over the source text `s`
  name=$1
  python3 - "$target" "$2" <<'PY'
import sys
path, code = sys.argv[1], sys.argv[2]
s = open(path).read()
before = s
s = eval(code)
if s == before:
    sys.exit("mutation did not apply")
open(path, "w").write(s)
PY
  if [ $? -ne 0 ]; then echo; echo "### $name: NOT APPLIED"; git checkout -- "$target"; return; fi
  echo
  echo "### $name"
  git diff --unified=0 -- "$target" | grep -E '^[-+][^-+]'
  out=$(env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test src/gmail 2>&1)
  code=$?
  echo "$out" | grep -E '^\(fail\)' | sed -E 's/ \[[0-9.]+ms\]$//' | sort -u
  echo "$out" | grep -E '^ *[0-9]+ (pass|fail)$'
  if [ "$code" -eq 0 ]; then echo "result: SURVIVED (exit 0)"; else echo "result: caught (exit $code)"; fi
  git checkout -- "$target"
}
FILE='return !!part.filename || (!!part.body?.attachmentId && hasAttachmentDisposition(part));'
RANK='const fallback = disposed || hasAttachmentDisposition(part);'
ORDER='return [...found.genuine, ...found.fallback];'
mutate "M1 a filename no longer makes a part a file" \
  "s.replace('$FILE', 'return !!part.body?.attachmentId && hasAttachmentDisposition(part);')"
mutate "M2 the disposition alone makes a part a file (the rule at 071d5f7)" \
  "s.replace('$FILE', 'return !!part.filename || hasAttachmentDisposition(part);')"
mutate "M3 an attachmentId alone makes a part a file" \
  "s.replace('$FILE', 'return !!part.filename || !!part.body?.attachmentId;')"
mutate "M4 only a filename makes a part a file" \
  "s.replace('$FILE', 'return !!part.filename;')"
mutate "M5 the disposition counts only without an attachmentId" \
  "s.replace('$FILE', 'return !!part.filename || (!part.body?.attachmentId && hasAttachmentDisposition(part));')"
mutate "M6 the body walk no longer skips file parts" \
  "s.replace('if (!part || depth > MAX_DEPTH || isFilePart(part)) {', 'if (!part || depth > MAX_DEPTH) {')"
mutate "M7 the body walk enters a non-text part held behind an attachmentId" \
  "s.replace('  } else if (part.body?.attachmentId) {\n    return;\n  }\n  for (const child of part.parts ?? []) {\n    collectBodyParts', '  }\n  for (const child of part.parts ?? []) {\n    collectBodyParts')"
mutate "M8 a stored part is read even behind an earlier candidate of its type with data in place" \
  "s.replace('if (settled.has(mimeType) || !(body?.data || body?.attachmentId)) {', 'if (settled.has(mimeType) || !body?.attachmentId) {')"
mutate "M9 no fallback rank: disposition-only text is an ordinary candidate, in tree order (the rule at ef5096b)" \
  "s.replace('$RANK', 'const fallback = false;')"
mutate "M10 the fallback rank is not inherited by the parts inside a disposed part" \
  "s.replace('$RANK', 'const fallback = hasAttachmentDisposition(part);')"
mutate "M11 fallbacks are taken ahead of genuine parts" \
  "s.replace('$ORDER', 'return [...found.fallback, ...found.genuine];')"
mutate "M12 fallbacks are never the body" \
  "s.replace('$ORDER', 'return found.genuine;')"
mutate "M13 every candidate is a fallback (no genuine rank)" \
  "s.replace('(fallback ? found.fallback : found.genuine).push(part);', 'found.fallback.push(part);')"
mutate "M14 where the stored body is not read, it blocks later text of its type instead of yielding to it" \
  "s.replace('  for (const { mimeType, body } of bodyCandidates(part)) {\n    if (!body?.data) {\n      continue;\n    }', '  const blocked = new Set<unknown>();\n  for (const { mimeType, body } of bodyCandidates(part)) {\n    if (!body?.data) {\n      if (body?.attachmentId) blocked.add(mimeType);\n      continue;\n    }\n    if (blocked.has(mimeType)) continue;')"
echo
echo "tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
