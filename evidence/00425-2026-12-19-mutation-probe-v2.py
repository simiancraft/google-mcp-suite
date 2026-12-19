#!/usr/bin/env python3
"""Mutation probe for the update_file_from_path change, second version.

The first version (00425-2026-12-19-mutation-probe.py) with the mutant of the Workspace refine
rewritten for the refine as it stands at 3b06efa, and five mutants added after it for the
case-insensitive match.

Each mutant is one edit to a source file of the change, in a scratch checkout of the head. The
tests the change owns are run against it; a mutant is killed when they fail. The file is restored
after each mutant, and the checkout must be clean at the end.
Usage: mutation-probe.py <scratch checkout of the head>
"""
import os
import subprocess
import sys

root = sys.argv[1]
TESTS = [
    "src/drive/methods/update_file_from_path",
    "src/drive/tools/upload_file_revision",
    "src/drive/operations.test.ts",
    "src/lib/limits.test.ts",
    "src/suite/counts.test.ts",
]
H = "src/drive/methods/update_file_from_path/handler.ts"
I = "src/drive/methods/update_file_from_path/index.ts"
S = "src/drive/methods/update_file_from_path/schema.ts"
MUTANTS = [
    ("the session request is POST, not PATCH", H, "method: 'PATCH',", "method: 'POST',"),
    ("the file ID is not encoded as one path segment", H, "encodeURIComponent(args.fileId)", "args.fileId"),
    ("the upload URL drops the file ID (a create, not an update)", H, "url: `${FILES_UPLOAD_URL}/${encodeURIComponent(args.fileId)}`,", "url: FILES_UPLOAD_URL,"),
    ("a Google Workspace target is not refused", H, "if (!file.mimeType || isGoogleNative(file.mimeType)) {", "if (!file.mimeType) {"),
    ("a target with no MIME type is not refused", H, "if (!file.mimeType || isGoogleNative(file.mimeType)) {", "if (file.mimeType && isGoogleNative(file.mimeType)) {"),
    ("the caller's mimeType is ignored", H, "mimeType: args.mimeType ?? file.mimeType,", "mimeType: file.mimeType,"),
    ("the file's current MIME type is not the default", H, "mimeType: args.mimeType ?? file.mimeType,", "mimeType: args.mimeType,"),
    ("the session body carries a metadata change", H, "metadata: {},", "metadata: { name: 'renamed' },"),
    ("the metadata read drops supportsAllDrives", H, "fields: 'mimeType',\n    supportsAllDrives: true,", "fields: 'mimeType',"),
    ("the upload drops supportsAllDrives", H, "params: { fields: METHOD_FILE_FIELDS, supportsAllDrives: true },", "params: { fields: METHOD_FILE_FIELDS },"),
    ("the upload selects other fields", H, "params: { fields: METHOD_FILE_FIELDS, supportsAllDrives: true },", "params: { fields: 'id', supportsAllDrives: true },"),
    ("the metadata read is skipped for a fixed type", H, "const { data: file } = await drive.files.get({\n    fileId: args.fileId,\n    fields: 'mimeType',\n    supportsAllDrives: true,\n  });", "const file = { mimeType: 'application/pdf' };"),
    ("the path is another file's", H, "path: args.path,", "path: `${args.path}.other`,"),
    ("annotated not destructive", I, "destructiveHint: true,", "destructiveHint: false,"),
    ("annotated idempotent", I, "idempotentHint: false,", "idempotentHint: true,"),
    ("annotated open-world", I, "openWorldHint: false,", "openWorldHint: true,"),
    ("another source page", I, "rest/v3/files/update',", "rest/v3/files/create',"),
    ("a relative path is accepted", S, "path: uploadPath,", "path: z.string(),"),
    ("a Google Workspace mimeType is accepted", S, "      .refine(\n        (mimeType) => !isGoogleNative(mimeType.toLowerCase()),\n        'must not be a Google Workspace type',\n      )\n", ""),
    ("the Workspace prefix is matched in the case the caller gave (the gap the review named)", S, "!isGoogleNative(mimeType.toLowerCase())", "!isGoogleNative(mimeType)"),
    ("the Workspace prefix is matched in upper case", S, "!isGoogleNative(mimeType.toLowerCase())", "!isGoogleNative(mimeType.toUpperCase())"),
    ("only a mimeType that is already lower case is checked", S, "!isGoogleNative(mimeType.toLowerCase())", "!(mimeType === mimeType.toLowerCase() && isGoogleNative(mimeType))"),
    ("the Workspace refusal is worded otherwise", S, "'must not be a Google Workspace type',", "'is not allowed',"),
    ("the caller's mimeType is lower-cased before it is sent", H, "mimeType: args.mimeType ?? file.mimeType,", "mimeType: args.mimeType?.toLowerCase() ?? file.mimeType,"),
    ("a mimeType with parameters is accepted", S, ".regex(/^[\\w.+-]+\\/[\\w.+-]+$/, 'must be a type/subtype MIME type, without parameters')", ".min(1)"),
    ("an empty fileId is accepted", S, "fileId: z.string().min(1)", "fileId: z.string()"),
    ("unknown keys are accepted", S, "input: z.strictObject({", "input: z.object({"),
    ("not registered", "src/drive/methods/registry.ts", "  update_file,\n  update_file_from_path,\n", "  update_file,\n"),
    ("the inline cap refusal names another operation", "src/drive/tools/upload_file_revision/handler.ts", "alternative: 'update_file_from_path',", "alternative: 'create_file_from_path',"),
    ("the inline cap refusal names nothing", "src/drive/tools/upload_file_revision/handler.ts", "    alternative: 'update_file_from_path',\n", ""),
    ("the inline cap moves up one byte", "src/drive/tools/upload_file_revision/handler.ts", "limit: MAX_DOWNLOAD_BYTES,", "limit: MAX_DOWNLOAD_BYTES + 1,"),
    ("assertWithinCap drops the alternative sentence", "src/lib/limits.ts", "(options.alternative ? ` For larger transfers, use ${options.alternative}.` : '')", "''"),
    ("assertWithinCap words the alternative sentence otherwise", "src/lib/limits.ts", "` For larger transfers, use ${options.alternative}.`", "` Use ${options.alternative} for larger transfers.`"),
]

env = {k: v for k, v in os.environ.items() if k not in ("CLAUDECODE", "AI_AGENT", "AGENT")}


def run_tests():
    return subprocess.run(["bun", "test", *TESTS], cwd=root, env=env, capture_output=True, text=True)


def clean():
    return subprocess.run(["git", "status", "--porcelain", "--untracked-files=no"], cwd=root, capture_output=True, text=True).stdout.strip() == ""


head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=root, capture_output=True, text=True).stdout.strip()
print(f"# Mutation probe for update_file_from_path at {head}")
print(f"tests: bun test {' '.join(TESTS)}")
assert clean(), "the checkout has tracked changes"
base = run_tests()
tail = [line for line in (base.stdout + base.stderr).splitlines() if line.strip().endswith((" pass", " fail"))]
print(f"unmutated: exit {base.returncode}; {'; '.join(t.strip() for t in tail)}")
assert base.returncode == 0, "the unmutated tests do not pass"
print()
survived = []
for number, (label, file, old, new) in enumerate(MUTANTS, 1):
    target = os.path.join(root, file)
    source = open(target).read()
    assert source.count(old) == 1, f"mutant {number}: expected one occurrence in {file}: {old!r}"
    open(target, "w").write(source.replace(old, new))
    try:
        result = run_tests()
    finally:
        open(target, "w").write(source)
    output = result.stdout + result.stderr
    failed = sorted({line.strip()[7:].split(" [")[0] for line in output.splitlines() if line.strip().startswith("(fail)")})
    killed = result.returncode != 0
    print(f"{number:2}. {'KILLED  ' if killed else 'SURVIVED'}  {label}  [{file}]")
    for name in failed[:3]:
        print(f"        fails: {name}")
    if len(failed) > 3:
        print(f"        and {len(failed) - 3} more")
    if killed and not failed:
        print("        fails: " + next((l.strip() for l in output.splitlines() if "error" in l.lower()), "non-zero exit"))
    if not killed:
        survived.append(label)
print()
assert clean(), "the checkout was not restored"
print("checkout restored: 0 tracked changes")
final = run_tests()
print(f"unmutated again: exit {final.returncode}")
print(f"\n## {len(MUTANTS) - len(survived)} of {len(MUTANTS)} mutants killed" + (f"; SURVIVED: {'; '.join(survived)}" if survived else ""))
sys.exit(0 if not survived and final.returncode == 0 else 1)
