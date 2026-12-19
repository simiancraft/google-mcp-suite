#!/usr/bin/env python3
"""Mutation probe for the download_file and get_operation change.

Each mutant is one edit to a source file of the change, in a scratch checkout of the head. The
tests are run against it; a mutant is killed when they fail. The file is restored after each
mutant, and the checkout must be clean at the end.
Usage: mutation-probe.py <scratch checkout of the head>
"""
import os
import subprocess
import sys

root = sys.argv[1]
TESTS = ["src/drive", "src/lib/limits.test.ts", "src/suite"]
D = "src/drive/lib/download.ts"
DH = "src/drive/methods/download_file/handler.ts"
DI = "src/drive/methods/download_file/index.ts"
DS = "src/drive/methods/download_file/schema.ts"
GH = "src/drive/methods/get_operation/handler.ts"
GI = "src/drive/methods/get_operation/index.ts"
GS = "src/drive/methods/get_operation/schema.ts"
E = "src/drive/entities/DownloadOperation.ts"
R = "src/drive/methods/registry.ts"
RC = "src/drive/tools/read_file_content/handler.ts"
DC = "src/drive/tools/download_file_content/handler.ts"
C = "src/drive/lib/content.ts"
L = "src/lib/limits.ts"
ALT = "    alternative: LARGER_DOWNLOADS,\n"
ALT6 = "      alternative: LARGER_DOWNLOADS,\n"
# (label, file, old, new, which occurrence of old; 0 is the first)
MUTANTS = [
    ("an operation with no done field is treated as done", D, "done: operation.done === true", "done: operation.done !== false", 0),
    ("a pending operation is not returned early", D, "  if (!state.done) return state;\n", "", 0),
    ("a failed operation's error is ignored", D, "  if (operation.error) {", "  if (false) {", 0),
    ("a failed operation is thrown, not returned", D, "    return { ...state, error: { code: code ?? undefined, message: message ?? undefined } };", "    throw new Error(message ?? 'failed');", 0),
    ("the error code is dropped", D, "code: code ?? undefined,", "code: undefined,", 0),
    ("the error message is dropped", D, "message: message ?? undefined }", "message: undefined }", 0),
    ("the receipt is returned under another key", D, "return { ...state, file: await saveDownload(", "return { ...state, saved: await saveDownload(", 0),
    ("a failed save is reported as a result, not thrown", D, "    throw new Error(\n      `Operation ${state.name} is done, but its content was not saved; ` +", "    return state; throw new Error(\n      `Operation ${state.name} is done, but its content was not saved; ` +", 0),
    ("the save error does not name the operation", D, "`Operation ${state.name} is done,", "`The operation is done,", 0),
    ("the save error drops the reason", D, "`get_operation with that name tries again. ${errorMessage(error)}`,", "`get_operation with that name tries again.`,", 0),
    ("the save error does not point at get_operation", D, "`get_operation with that name tries again. ", "`try again. ", 0),
    ("a host that only ends in google.com is accepted", D, "/(?:^|\\.)(?:google|googleapis)\\.com$/", "/(?:google|googleapis)\\.com$/", 0),
    ("a Google name followed by another domain is accepted", D, "(?:google|googleapis)\\.com$/", "(?:google|googleapis)\\.com/", 0),
    ("googleusercontent.com is accepted", D, "(?:google|googleapis)\\.com$/", "(?:google|googleapis|googleusercontent)\\.com$/", 0),
    ("any host is accepted", D, "if (url?.protocol !== 'https:' || !GOOGLE_HOST.test(url.hostname)) {", "if (url?.protocol !== 'https:') {", 0),
    ("plain http is accepted", D, "if (url?.protocol !== 'https:' || !GOOGLE_HOST.test(url.hostname)) {", "if (url === undefined || !GOOGLE_HOST.test(url.hostname)) {", 0),
    ("the download URI is read from another field", D, "operation.response?.['downloadUri']", "operation.response?.['uri']", 0),
    ("the content is requested as a buffer, not a stream", D, "responseType: 'stream',", "responseType: 'arraybuffer',", 0),
    ("the content request lets the client throw on a bad status", D, ", validateStatus: () => true }", " }", 0),
    ("only a 4xx or 5xx content answer is refused", D, "if (response.status !== 200) {", "if (response.status >= 400) {", 0),
    ("a refused content answer is left open", D, "    response.data.destroy();\n", "", 0),
    ("the content status is left out of the error", D, "with HTTP ${response.status}.`", "with an error.`", 0),
    ("the receipt keeps the MIME type's parameters", D, "response.headers.get('content-type')?.split(';', 1)[0]?.trim()", "response.headers.get('content-type') ?? undefined", 0),
    ("content with no declared type is recorded as another type", D, "const UNNAMED_TYPE = 'application/octet-stream';", "const UNNAMED_TYPE = 'binary/octet-stream';", 0),
    ("a client with no account auth is not refused", D, "  if (auth === undefined || typeof auth === 'string') {", "  if (false) {", 0),
    ("the content request is sent to another address", D, "{ url: uri, ", "{ url: `${uri}?alt=media`, ", 0),
    ("the savePath note about pending and failed operations is dropped", D, "  `${savePath.description} Nothing is written while the operation is still in progress, ` +\n    'or when it failed.',", "  `${savePath.description}`,", 0),
    ("download_file: the destination is not checked by the guard", DH, "await saveDestination(args.savePath)", "args.savePath", 0),
    ("download_file: the destination is checked after Drive is called", DH, "  const destination = await saveDestination(args.savePath);\n  const { data } = await drive.files.download(\n    forGoogle({ fileId: args.fileId, mimeType: args.mimeType, revisionId: args.revisionId }),\n  );", "  const { data } = await drive.files.download(\n    forGoogle({ fileId: args.fileId, mimeType: args.mimeType, revisionId: args.revisionId }),\n  );\n  const destination = await saveDestination(args.savePath);", 0),
    ("download_file: mimeType is not sent", DH, "mimeType: args.mimeType, ", "", 0),
    ("download_file: revisionId is not sent", DH, ", revisionId: args.revisionId }", " }", 0),
    ("download_file: another file is requested", DH, "fileId: args.fileId,", "fileId: `${args.fileId}x`,", 0),
    ("download_file: an operation already done is not settled", DH, "  return settleDownload(drive, data, destination);", "  return { name: data.name ?? '', done: false };", 0),
    ("get_operation: the destination is not checked by the guard", GH, "await saveDestination(args.savePath)", "args.savePath", 0),
    ("get_operation: the destination is checked after Drive is called", GH, "  const destination = await saveDestination(args.savePath);\n  const { data } = await drive.operations.get({ name: args.name });", "  const { data } = await drive.operations.get({ name: args.name });\n  const destination = await saveDestination(args.savePath);", 0),
    ("get_operation: another name is read", GH, "{ name: args.name }", "{ name: `operations/${args.name}` }", 0),
    ("download_file: savePath is optional", DS, "savePath: downloadSavePath,", "savePath: downloadSavePath.optional(),", 0),
    ("download_file: fileId is optional", DS, "fileId: z.string().describe(", "fileId: z.string().optional().describe(", 0),
    ("download_file: unknown keys are accepted", DS, "input: z.strictObject({", "input: z.object({", 0),
    ("get_operation: savePath is optional", GS, "savePath: downloadSavePath,", "savePath: downloadSavePath.optional(),", 0),
    ("get_operation: an empty name is accepted", GS, "      .min(1)\n", "", 0),
    ("get_operation: unknown keys are accepted", GS, "input: z.strictObject({", "input: z.object({", 0),
    ("the output requires a file", E, "file: SavedFile.optional().describe(", "file: SavedFile.describe(", 0),
    ("the output's done is optional", E, "  done: z\n    .boolean()\n", "  done: z\n    .boolean()\n    .optional()\n", 0),
    ("download_file: annotated not read-only", DI, "readOnlyHint: true,", "readOnlyHint: false,", 0),
    ("download_file: annotated destructive", DI, "destructiveHint: false,", "destructiveHint: true,", 0),
    ("download_file: annotated not idempotent", DI, "idempotentHint: true,", "idempotentHint: false,", 0),
    ("download_file: annotated open-world", DI, "openWorldHint: false,", "openWorldHint: true,", 0),
    ("download_file: another source page", DI, "rest/v3/files/download',", "rest/v3/files/export',", 0),
    ("get_operation: annotated not read-only", GI, "readOnlyHint: true,", "readOnlyHint: false,", 0),
    ("get_operation: annotated not idempotent", GI, "idempotentHint: true,", "idempotentHint: false,", 0),
    ("get_operation: annotated open-world", GI, "openWorldHint: false,", "openWorldHint: true,", 0),
    ("get_operation: another source page", GI, "rest/v3/operations/get',", "rest/v3/operations/list',", 0),
    ("download_file is not registered", R, "  download_file,\n  watch_file,", "  watch_file,", 0),
    ("get_operation is not registered", R, "  // operations\n  get_operation,\n", "", 0),
    ("read_file_content: the declared-size refusal names no alternative", RC, ALT, "", 0),
    ("read_file_content: the arrived-bytes refusal names no alternative", RC, ALT, "", 1),
    ("read_file_content: the declared-size check is removed", RC, "  assertWithinCap(meta.size, {\n    limit: MAX_DOWNLOAD_BYTES,\n    subject: 'File',\n    action: 'content reads',\n    alternative: LARGER_DOWNLOADS,\n  });\n", "", 0),
    ("read_file_content: the arrived-bytes check is removed", RC, "  assertWithinCap(bytes.byteLength, {\n    limit: MAX_DOWNLOAD_BYTES,\n    subject: 'File content',\n    action: 'content reads',\n    alternative: LARGER_DOWNLOADS,\n  });\n", "", 0),
    ("read_file_content: the cap moves up one byte", RC, "limit: MAX_DOWNLOAD_BYTES,", "limit: MAX_DOWNLOAD_BYTES + 1,", 0),
    ("download_file_content: the declared-size refusal names no alternative", DC, ALT6, "", 0),
    ("download_file_content: the arrived-bytes refusal names no alternative", DC, ALT6, "", 1),
    ("download_file_content: the declared-size check is removed", DC, "    assertWithinCap(selected.size, {\n      limit: MAX_DOWNLOAD_BYTES,\n      subject: 'File',\n      action: 'base64 downloads',\n      alternative: LARGER_DOWNLOADS,\n    });\n", "", 0),
    ("download_file_content: the arrived-bytes check is removed", DC, "    assertWithinCap(bytes.byteLength, {\n      limit: MAX_DOWNLOAD_BYTES,\n      subject: 'File content',\n      action: 'base64 downloads',\n      alternative: LARGER_DOWNLOADS,\n    });\n", "", 0),
    ("download_file_content: the cap moves up one byte", DC, "limit: MAX_DOWNLOAD_BYTES,", "limit: MAX_DOWNLOAD_BYTES + 1,", 1),
    ("the alternative sentence names another operation", C, "'download_file saves a larger file to a local path.'", "'export_file saves a larger file to a local path.'", 0),
    ("assertWithinCap drops the alternative sentence", L, "(options.alternative ? ` ${options.alternative}` : '')", "''", 0),
    ("assertWithinCap drops the deferral sentence", L, "(options.deferral ? ` Larger transfers are deferred to ${options.deferral}.` : '') +", "", 0),
    ("the served instructions do not name get_operation", "src/drive/instructions.ts", "call get_operation ", "call it again ", 0),
    # The edits below are to the code 4eb60fa added: what a caller is told when the transport fails.
    ("before any answer: the transport's message is appended to the error", D, "`The request for the content failed before Drive answered${failureCode(error)}.`,", "`The request for the content failed before Drive answered${failureCode(error)}. ${errorMessage(error)}`,", 0),
    ("before any answer: the transport's error is passed on as it is", D, "    .catch((error: unknown) => {\n      throw new Error(\n        `The request for the content failed before Drive answered${failureCode(error)}.`,\n        { cause: error },\n      );\n    });", "    ;", 0),
    ("before any answer: the error code is left out", D, "failed before Drive answered${failureCode(error)}.`", "failed before Drive answered.`", 0),
    ("before any answer: the wording loses its final period", D, "failed before Drive answered${failureCode(error)}.`", "failed before Drive answered${failureCode(error)}`", 0),
    ("partway: the content stream is handed to the writer as it is", D, "transferOf(response.data)", "response.data", 0),
    ("partway: the transport's message is appended to the error", D, "`the transfer from Drive stopped before the content ended${failureCode(error)}`", "`the transfer from Drive stopped before the content ended${failureCode(error)}: ${errorMessage(error)}`", 0),
    ("partway: the error code is left out", D, "stopped before the content ended${failureCode(error)}`", "stopped before the content ended`", 0),
    ("partway: a failed transfer does not fail the stream being written", D, "    content.destroy(\n      new Error(`the transfer from Drive stopped before the content ended${failureCode(error)}`, {\n        cause: error,\n      }),\n    );", "    content.end();", 0),
    ("the source is left open when the writer closes", D, "  content.once('close', () => source.destroy());\n", "", 0),
    ("any string is shown as the error code", D, "typeof code === 'string' && /^\\w{1,40}$/.test(code)", "typeof code === 'string'", 0),
    ("a code that only starts with a word is shown whole", D, "/^\\w{1,40}$/.test(code)", "/^\\w{1,40}/.test(code)", 0),
    ("a code that only ends with a word is shown whole", D, "/^\\w{1,40}$/.test(code)", "/\\w{1,40}$/.test(code)", 0),
    ("a code of any length is shown", D, "/^\\w{1,40}$/.test(code)", "/^\\w+$/.test(code)", 0),
    ("a code that is not a string is shown", D, "typeof code === 'string' && /^\\w{1,40}$/.test(code)", "/^\\w{1,40}$/.test(String(code))", 0),
    ("the code is shown without its parentheses", D, "? ` (${code})` : ''", "? ` ${code}` : ''", 0),
    ("the code of a thrown value that is not an Error is read", D, "error instanceof Error && 'code' in error ? error.code : undefined", "typeof error === 'object' && error !== null && 'code' in error ? (error as { code: unknown }).code : undefined", 0),
]

env = {k: v for k, v in os.environ.items() if k not in ("CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "AI_AGENT", "AGENT")}


def run_tests():
    return subprocess.run(["bun", "test", *TESTS], cwd=root, env=env, capture_output=True, text=True)


def clean():
    return subprocess.run(["git", "status", "--porcelain", "--untracked-files=no"], cwd=root, capture_output=True, text=True).stdout.strip() == ""


def replace_nth(text, old, new, n):
    at = -1
    for _ in range(n + 1):
        at = text.find(old, at + 1)
        if at < 0:
            return None
    return text[:at] + new + text[at + len(old):]


head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=root, capture_output=True, text=True).stdout.strip()
print(f"# Mutation probe for download_file and get_operation at {head}")
print(f"tests: bun test {' '.join(TESTS)}")
assert clean(), "the checkout has tracked changes"
base = run_tests()
tail = [line.strip() for line in (base.stdout + base.stderr).splitlines() if line.strip().endswith((" pass", " fail"))]
print(f"unmutated: exit {base.returncode}; {', '.join(tail)}")
assert base.returncode == 0, "the unmutated tests fail"
print()
killed = 0
survivors = []
for number, (label, file, old, new, nth) in enumerate(MUTANTS, 1):
    target = os.path.join(root, file)
    original = open(target).read()
    mutated = replace_nth(original, old, new, nth)
    if mutated is None:
        print(f"{number:2}. NOT APPLIED  {label}  ({file}: the text to replace was not found)")
        survivors.append(f"{label} (not applied)")
        continue
    open(target, "w").write(mutated)
    try:
        result = run_tests()
    finally:
        open(target, "w").write(original)
    fails = [line.strip() for line in (result.stdout + result.stderr).splitlines() if line.strip().endswith(" fail")]
    if result.returncode != 0:
        killed += 1
        first = next((line.strip() for line in (result.stdout + result.stderr).splitlines() if line.startswith("(fail)")), "")
        print(f"{number:2}. killed    {label}  [{file}]  {fails[-1] if fails else ''}; first: {first[:150]}")
    else:
        survivors.append(label)
        print(f"{number:2}. SURVIVED  {label}  [{file}]")
print()
assert clean(), "a mutant was not restored"
print("the checkout is clean after the run")
print(f"## {killed} of {len(MUTANTS)} mutants killed; {len(survivors)} survived")
for label in survivors:
    print(f"  survived: {label}")
