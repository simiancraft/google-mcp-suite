#!/usr/bin/env bash
# Mutations of the rule added at c038276: a stored body that was read is not a file, wherever
# it sits. `readStoredBodies` in src/gmail/lib/message.ts names the parts that hold a read body
# (the part and every part around it), and the file filters of the three unserved handlers
# under src/gmail/tools/ leave those parts in place. Each mutation is applied to a clean
# checkout, the Gmail tests are run, and the file is restored. A mutation that the tests do
# not catch prints SURVIVED.
# Usage: holder-mutations.sh <checkout at the head, installed>
cd "$1" || exit 2
echo "head: $(git rev-parse HEAD)"
echo "tracked changes before: $(git status --porcelain --untracked-files=no | wc -l)"
echo "bun: $(bun --version)"
echo "tests per mutation: bun test src/gmail"
mutate() { # name, target file, python expression over the source text `s`
  name=$1
  target=$2
  python3 - "$target" "$3" <<'PY'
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
  echo "file: $target"
  git diff --unified=0 -- "$target" | grep -E '^[-+][^-+]'
  out=$(env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u AGENT bun test src/gmail 2>&1)
  code=$?
  echo "$out" | grep -E '^\(fail\)' | sed -E 's/ \[[0-9.]+ms\]$//' | sort -u
  echo "$out" | grep -E '^ *[0-9]+ (pass|fail)$'
  if [ "$code" -eq 0 ]; then echo "result: SURVIVED (exit 0)"; else echo "result: caught (exit $code)"; fi
  git checkout -- "$target"
}
LIB=src/gmail/lib/message.ts
UPDATE=src/gmail/tools/update_draft/handler.ts
DRAFT=src/gmail/tools/get_draft/handler.ts
MESSAGE=src/gmail/tools/get_message/handler.ts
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
mutate "U1 update_draft: withoutFiles drops a holder like any other file (the handler at 7885a36)" "$UPDATE" \
  "s.replace('(file && !holders?.has(part))', 'file')"
mutate "U2 update_draft: the holders are not handed to withoutFiles" "$UPDATE" \
  "s.replace('withoutFiles(payload, read?.holders)', 'withoutFiles(payload)')"
mutate "U3 update_draft: a part inside a file is not itself treated as a file" "$UPDATE" \
  "s.replace('withoutFiles(child, holders, file, depth + 1)', 'withoutFiles(child, holders, false, depth + 1)')"
mutate "U4 update_draft: when a body was read, a filename or an attachmentId no longer makes a part a file, and the inside of a holder is not inside a file" "$UPDATE" \
  "s.replace('withoutFiles(child, holders, file, depth + 1)', 'withoutFiles(child, holders, file && !holders?.has(part), depth + 1)').replace('    !!part.filename ||\n    !!part.body?.attachmentId ||\n', '    (!holders?.size && (!!part.filename || !!part.body?.attachmentId)) ||\n')"
mutate "D1 get_draft: withoutAttachments drops a holder like any other attachment (the handler at 7885a36)" "$DRAFT" \
  "s.replace('(inside && !holders.has(part))', 'inside')"
mutate "D2 get_draft: a part inside an attachment is not itself treated as attached" "$DRAFT" \
  "s.replace('withoutAttachments(child, holders, inside, depth + 1)', 'withoutAttachments(child, holders, false, depth + 1)')"
mutate "D3 get_draft: the holders handed to withoutAttachments are an empty set" "$DRAFT" \
  "s.replace('withoutAttachments(read.payload ?? message.payload, holders)', 'withoutAttachments(read.payload ?? message.payload, new Set())')"
mutate "G1 get_message: withoutAttachmentData blanks a holder like any other attachment (the handler at 7885a36)" "$MESSAGE" \
  "s.replace('if (attached && part.body && !holders.has(part)) copy.body', 'if (attached && part.body) copy.body')"
mutate "G2 get_message: data inside an attachment is kept whenever the message has a holder" "$MESSAGE" \
  "s.replace('if (attached && part.body && !holders.has(part)) copy.body', 'if (attached && part.body && !holders.size) copy.body')"
mutate "G3 get_message: a part inside an attachment is not itself treated as attached" "$MESSAGE" \
  "s.replace('withoutAttachmentData(child, holders, attached, depth + 1)', 'withoutAttachmentData(child, holders, false, depth + 1)')"
mutate "G4 get_message: the holders handed to withoutAttachmentData are an empty set" "$MESSAGE" \
  "s.replace('withoutAttachmentData(read.message.payload, read.holders)', 'withoutAttachmentData(read.message.payload, new Set())')"
echo
echo "tracked changes after: $(git status --porcelain --untracked-files=no | wc -l)"
