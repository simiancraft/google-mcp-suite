#!/usr/bin/env bash
# Mutations of the stored-body change for issue #446, at the head under proof.
#   M*  the file-part rule, the two-rank body walk, and the stored-body choice (src/gmail/lib/message.ts)
#   O*  the order of siblings inside a part that carries an attachment disposition (added at 128c687)
#   S*  the stored-body choice: which candidates can settle a type, and in what order (changed at 9a124b7)
#   C*  the read itself: the size checks, the missing-content check, the cleared attachmentId
#   H*  the holders that readStoredBodies names
#   G*, D*, U*  the file filters and the read calls of tools/get_message, tools/get_draft, tools/update_draft
# Each mutation is applied to a clean checkout, the Gmail tests are run, and the file is restored.
# A mutation that the tests do not catch prints SURVIVED.
# Usage: mutations-9a124b7.sh <checkout at the head, installed>
cd "$1" || exit 2
echo "head: $(git rev-parse HEAD)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
echo "bun: $(bun --version)"
echo "tests per mutation: bun test src/gmail"
applied=0; caught=0; survived=0; notapplied=0
mutate() { # name, target file, python expression over the source text `s`
  name=$1
  target=$2
  python3 -I - "$target" "$3" <<'PY'
import sys
path, code = sys.argv[1], sys.argv[2]
s = open(path).read()
before = s
s = eval(code)
if s == before:
    sys.exit("mutation did not apply")
open(path, "w").write(s)
PY
  if [ $? -ne 0 ]; then echo; echo "### $name: NOT APPLIED"; notapplied=$((notapplied+1)); git checkout -- "$target"; return; fi
  applied=$((applied+1))
  echo
  echo "### $name"
  echo "file: $target"
  git diff --unified=0 -- "$target" | grep -E '^[-+][^-+]'
  out=$(env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test src/gmail 2>&1)
  code=$?
  echo "$out" | grep -E '^\(fail\)' | sed -E 's/ \[[0-9.]+ms\]$//' | sort -u
  echo "$out" | grep -E '^ *[0-9]+ (pass|fail)$'
  if [ "$code" -eq 0 ]; then echo "result: SURVIVED (exit 0)"; survived=$((survived+1)); else echo "result: caught (exit $code)"; caught=$((caught+1)); fi
  git checkout -- "$target"
}
LIB=src/gmail/lib/message.ts
UPDATE=src/gmail/tools/update_draft/handler.ts
DRAFT=src/gmail/tools/get_draft/handler.ts
MESSAGE=src/gmail/tools/get_message/handler.ts
FILE='return !!part.filename || (!!part.body?.attachmentId && hasAttachmentDisposition(part));'
RANK='const fallback = disposed || hasAttachmentDisposition(part);'
ORDER='return [...genuine, ...fallback];'
CHOICE='const candidates = [...genuine, ...fallback.filter(({ body }) => !body?.data)];'
SIBLINGS='        ...children.filter((child) => !hasAttachmentDisposition(child)),\n        ...children.filter(hasAttachmentDisposition),\n'
mutate "M1 a filename no longer makes a part a file" "$LIB" \
  "s.replace('$FILE', 'return !!part.body?.attachmentId && hasAttachmentDisposition(part);')"
mutate "M2 the disposition alone makes a part a file" "$LIB" \
  "s.replace('$FILE', 'return !!part.filename || hasAttachmentDisposition(part);')"
mutate "M3 an attachmentId alone makes a part a file" "$LIB" \
  "s.replace('$FILE', 'return !!part.filename || !!part.body?.attachmentId;')"
mutate "M4 only a filename makes a part a file" "$LIB" \
  "s.replace('$FILE', 'return !!part.filename;')"
mutate "M5 the disposition counts only without an attachmentId" "$LIB" \
  "s.replace('$FILE', 'return !!part.filename || (!part.body?.attachmentId && hasAttachmentDisposition(part));')"
mutate "M6 the body walk no longer skips file parts" "$LIB" \
  "s.replace('if (!part || depth > MAX_DEPTH || isFilePart(part)) {', 'if (!part || depth > MAX_DEPTH) {')"
mutate "M7 the body walk enters a non-text part held behind an attachmentId" "$LIB" \
  "s.replace('  } else if (part.body?.attachmentId) {\n    return;\n  }\n', '  }\n')"
mutate "M8 a stored part is read even behind an earlier candidate of its type with data in place" "$LIB" \
  "s.replace('if (settled.has(mimeType) || !(body?.data || body?.attachmentId)) {', 'if (settled.has(mimeType) || !body?.attachmentId) {')"
mutate "M9 no fallback rank: disposition-only text is an ordinary candidate, in tree order" "$LIB" \
  "s.replace('$RANK', 'const fallback = false;')"
mutate "M10 the fallback rank is not inherited by the parts inside a disposed part" "$LIB" \
  "s.replace('$RANK', 'const fallback = hasAttachmentDisposition(part);')"
mutate "M11 the projection takes fallbacks ahead of genuine parts" "$LIB" \
  "s.replace('$ORDER', 'return [...fallback, ...genuine];')"
mutate "M12 the projection never takes a fallback as the body" "$LIB" \
  "s.replace('$ORDER', 'return genuine;')"
mutate "M13 every candidate is a fallback (no genuine rank)" "$LIB" \
  "s.replace('(fallback ? found.fallback : found.genuine).push(part);', 'found.fallback.push(part);')"
mutate "M14 where the stored body is not read, it blocks later text of its type instead of yielding to it" "$LIB" \
  "s.replace('  for (const { mimeType, body } of bodyCandidates(part)) {\n    if (!body?.data) {\n      continue;\n    }', '  const blocked = new Set<unknown>();\n  for (const { mimeType, body } of bodyCandidates(part)) {\n    if (!body?.data) {\n      if (body?.attachmentId) blocked.add(mimeType);\n      continue;\n    }\n    if (blocked.has(mimeType)) continue;')"
mutate "O1 inside a disposed part the children are walked in message order (the walk at c038276)" "$LIB" \
  "s.replace('  const ordered = fallback\n', '  const ordered = false\n')"
mutate "O2 inside a disposed part a child with a disposition of its own comes first" "$LIB" \
  "s.replace('$SIBLINGS', '        ...children.filter(hasAttachmentDisposition),\n        ...children.filter((child) => !hasAttachmentDisposition(child)),\n')"
mutate "O3 inside a disposed part a child with a disposition of its own is not walked at all" "$LIB" \
  "s.replace('        ...children.filter(hasAttachmentDisposition),\n', '')"
mutate "O4 the reordering uses the part's own disposition only, not one inherited from a part around it" "$LIB" \
  "s.replace('  const ordered = fallback\n', '  const ordered = hasAttachmentDisposition(part)\n')"
mutate "S1 fallback text with its data in place settles its type in the stored-body choice (the rule at f2504ad)" "$LIB" \
  "s.replace('$CHOICE', 'const candidates = [...genuine, ...fallback];')"
mutate "S2 no text with its data in place settles its type, genuine text included" "$LIB" \
  "s.replace('$CHOICE', 'const candidates = [...genuine, ...fallback].filter(({ body }) => !body?.data);')"
mutate "S3 genuine text with its data in place is passed over, and fallback text in place settles" "$LIB" \
  "s.replace('$CHOICE', 'const candidates = [...genuine.filter(({ body }) => !body?.data), ...fallback];')"
mutate "S4 a stored fallback is never read" "$LIB" \
  "s.replace('$CHOICE', 'const candidates = genuine;')"
mutate "S5 a stored fallback is chosen ahead of every genuine candidate" "$LIB" \
  "s.replace('$CHOICE', 'const candidates = [...fallback.filter(({ body }) => !body?.data), ...genuine];')"
mutate "S6 only the fallback candidates are considered, never a genuine one" "$LIB" \
  "s.replace('$CHOICE', 'const candidates = fallback.filter(({ body }) => !body?.data);')"
mutate "S7 only the first fallback candidate is considered: a stored fallback is read only when no fallback text precedes it" "$LIB" \
  "s.replace('$CHOICE', 'const candidates = [...genuine, ...fallback.slice(0, 1).filter(({ body }) => !body?.data)];')"
mutate "S8 a stored fallback is read only when it is the last fallback candidate" "$LIB" \
  "s.replace('$CHOICE', 'const candidates = [...genuine, ...fallback.slice(-1).filter(({ body }) => !body?.data)];')"
mutate "C1 no size check on the part's reported size before the read" "$LIB" \
  "s.replace('    assertWithinCap(part.body?.size, cap);\n', '')"
mutate "C2 no size check on the decoded bytes after the read" "$LIB" \
  "s.replace(\"    assertWithinCap(Buffer.byteLength(data.data, 'base64url'), cap);\n\", '')"
mutate "C3 a read that returns no content is not an error" "$LIB" \
  "s.replace(\"    if (data.data == null) {\n      throw new Error('Missing stored message body content.');\n    }\n\", '').replace('data: data.data } });', 'data: data.data ?? undefined } });')"
mutate "C4 the read copy keeps its attachmentId" "$LIB" \
  "s.replace('body: { ...part.body, attachmentId: null, data: data.data }', 'body: { ...part.body, data: data.data }')"
mutate "C5 the read asks for the attachment under an empty message id" "$LIB" \
  "s.replace(\"      messageId: message.id ?? '',\n      id: part.body?.attachmentId ?? '',\", \"      messageId: '',\n      id: part.body?.attachmentId ?? '',\")"
mutate "C6 only the first stored body is read (one type, not both)" "$LIB" \
  "s.replace('  for (const part of stored) {\n', '  for (const part of stored.slice(0, 1)) {\n')"
mutate "H1 the part a stored body was read into is not named as a holder" "$LIB" \
  "s.replace('      holders.add(body);\n', '')"
mutate "H2 the read copy is not the holder; the stored part it replaced is" "$LIB" \
  "s.replace('      holders.add(body);\n', '      holders.add(part);\n')"
mutate "H3 the parts around a read body are not holders" "$LIB" \
  "s.replace('    if (around.parts.some((child) => holders.has(child))) {\n      holders.add(around);\n    }\n', '')"
mutate "H4 every part with children is a holder, whether or not it holds a read body" "$LIB" \
  "s.replace('    if (around.parts.some((child) => holders.has(child))) {\n      holders.add(around);\n    }\n', '    holders.add(around);\n')"
mutate "H5 a part is a holder only when its first child is (not when any child is)" "$LIB" \
  "s.replace('around.parts.some((child) => holders.has(child))', 'around.parts.slice(0, 1).some((child) => holders.has(child))')"
mutate "G0 get_message: stored bodies are never read (the handler on main)" "$MESSAGE" \
  "s.replace('const read = metadata ? undefined : await readStoredBodies(gmail, data);', 'const read = metadata ? undefined : { message: data, holders: new Set<gmail_v1.Schema\$MessagePart>() };')"
mutate "G1 get_message: withoutAttachmentData blanks a holder like any other attachment" "$MESSAGE" \
  "s.replace('if (attached && part.body && !holders.has(part)) copy.body', 'if (attached && part.body) copy.body')"
mutate "G2 get_message: data inside an attachment is kept whenever the message has a holder" "$MESSAGE" \
  "s.replace('if (attached && part.body && !holders.has(part)) copy.body', 'if (attached && part.body && !holders.size) copy.body')"
mutate "G3 get_message: a part inside an attachment is not itself treated as attached" "$MESSAGE" \
  "s.replace('withoutAttachmentData(child, holders, attached, depth + 1)', 'withoutAttachmentData(child, holders, false, depth + 1)')"
mutate "G4 get_message: the holders handed to withoutAttachmentData are an empty set" "$MESSAGE" \
  "s.replace('withoutAttachmentData(read.message.payload, read.holders)', 'withoutAttachmentData(read.message.payload, new Set())')"
mutate "G5 get_message: stored bodies are read for MINIMAL and METADATA_ONLY too" "$MESSAGE" \
  "s.replace('const read = metadata ? undefined : await readStoredBodies(gmail, data);', 'const read = await readStoredBodies(gmail, data);')"
mutate "D0 get_draft: stored bodies are never read (the handler on main)" "$DRAFT" \
  "s.replace('const { message: read, holders } = await readStoredBodies(gmail, message);', 'const { message: read, holders } = { message, holders: new Set<gmail_v1.Schema\$MessagePart>() };')"
mutate "D1 get_draft: withoutAttachments drops a holder like any other attachment" "$DRAFT" \
  "s.replace('(inside && !holders.has(part))', 'inside')"
mutate "D2 get_draft: a part inside an attachment is not itself treated as attached" "$DRAFT" \
  "s.replace('withoutAttachments(child, holders, inside, depth + 1)', 'withoutAttachments(child, holders, false, depth + 1)')"
mutate "D3 get_draft: the holders handed to withoutAttachments are an empty set" "$DRAFT" \
  "s.replace('withoutAttachments(read.payload ?? message.payload, holders)', 'withoutAttachments(read.payload ?? message.payload, new Set())')"
mutate "D4 get_draft: the filter runs on the payload as Gmail returned it, not on the one with the bodies read" "$DRAFT" \
  "s.replace('withoutAttachments(read.payload ?? message.payload, holders)', 'withoutAttachments(message.payload, holders)')"
mutate "U0 update_draft: a kept body is never read (the handler on main)" "$UPDATE" \
  "s.replace('const read = preserve && data.message ? await readStoredBodies(gmail, data.message) : undefined;', 'const read = undefined as Awaited<ReturnType<typeof readStoredBodies>> | undefined;')"
mutate "U1 update_draft: withoutFiles drops a holder like any other file" "$UPDATE" \
  "s.replace('(file && !holders?.has(part))', 'file')"
mutate "U2 update_draft: the holders are not handed to withoutFiles" "$UPDATE" \
  "s.replace('withoutFiles(payload, read?.holders)', 'withoutFiles(payload)')"
mutate "U3 update_draft: a part inside a file is not itself treated as a file" "$UPDATE" \
  "s.replace('withoutFiles(child, holders, file, depth + 1)', 'withoutFiles(child, holders, false, depth + 1)')"
mutate "U4 update_draft: when a body was read, a filename or an attachmentId no longer makes a part a file, and the inside of a holder is not inside a file" "$UPDATE" \
  "s.replace('withoutFiles(child, holders, file, depth + 1)', 'withoutFiles(child, holders, file && !holders?.has(part), depth + 1)').replace('    !!part.filename ||\n    !!part.body?.attachmentId ||\n', '    (!holders?.size && (!!part.filename || !!part.body?.attachmentId)) ||\n')"
mutate "U5 update_draft: the stored bodies are read even when the call supplies a new body" "$UPDATE" \
  "s.replace('const read = preserve && data.message ? await readStoredBodies', 'const read = data.message ? await readStoredBodies')"
echo
echo "tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
echo "applied: $applied; caught: $caught; survived: $survived; not applied: $notapplied"
