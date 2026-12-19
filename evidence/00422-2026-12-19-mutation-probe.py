#!/usr/bin/env python3
"""Mutation probe of the create_file_from_path tests.
Usage: mutation-probe.py <throwaway checkout>
Each mutant replaces one exact source fragment (asserted to occur once), runs the two test
files, and restores the file with git. A mutant the tests fail is KILLED; one they pass SURVIVED.
"""
import subprocess, sys, pathlib, re
root = pathlib.Path(sys.argv[1])
LIB = 'src/drive/lib/upload.ts'
HANDLER = 'src/drive/methods/create_file_from_path/handler.ts'
SCHEMA = 'src/drive/methods/create_file_from_path/schema.ts'
CMD = ['bun', 'test', 'src/drive/lib/upload.test.ts', 'src/drive/methods/create_file_from_path']
MUTANTS = [
  ('resume from the byte sent, not the byte Drive acknowledged', LIB, '      offset = next;', '      offset = offset + length;'),
  ('open the path as given, skipping the guard', LIB, 'open(await permittedFilePath(upload.path), OPEN_FLAGS)', 'open(upload.path, OPEN_FLAGS)'),
  ('open with a blocking read, as before the FIFO fix', LIB, 'open(await permittedFilePath(upload.path), OPEN_FLAGS)', "open(await permittedFilePath(upload.path), 'r')"),
  ('accept anything that opens, not only a regular file', LIB, 'if (!stats.isFile()) {', 'if (false) {'),
  ('treat a 4xx on the session as retryable', LIB, 'if (response === undefined || response.status >= 500) {', 'if (response === undefined || response.status >= 400) {'),
  ('accept any session URI host', LIB, "if (uri?.protocol !== 'https:' || !uri.hostname.endsWith('.googleapis.com')) {", "if (uri?.protocol !== 'https:') {"),
  ('accept a session start that Drive refused', LIB, 'if (response.status !== 200) {', 'if (false) {'),
  ('never give up on a stalled upload', LIB, 'if (stalls >= MAX_STALLS) {', 'if (stalls >= MAX_STALLS * 1000) {'),
  ('count an answered status question as a stall of its own', LIB, 'if (advanced || asking) continue;', 'if (advanced) continue;'),
  ('swallow errors that carry a response', LIB, '    if ((error as { response?: unknown }).response !== undefined) throw error;\n', ''),
  ('send the rest of the file as one chunk, unbounded', LIB, 'const length = asking ? 0 : Math.min(chunkBytes, size - offset);', 'const length = asking ? 0 : size - offset;'),
  ('accept a Range header past the end of the file', LIB, 'if (!(next <= size)) {', 'if (false) {'),
  ('never say that Drive may hold the finished file', LIB, 'if (offset + length === size) endSent = true;', ''),
  ('omit the declared upload length from the session request', LIB, "      'X-Upload-Content-Length': String(size),\n", ''),
  ('leave the file handle open', LIB, '    await file.close();', '    void file;'),
  ('handler: no default name from the path', HANDLER, 'name: args.name ?? basename(args.path),', 'name: args.name,'),
  ('handler: do not ask Drive for the projected fields', HANDLER, 'params: { fields: METHOD_FILE_FIELDS, supportsAllDrives: true },', 'params: { supportsAllDrives: true },'),
  ('schema: accept a relative path', LIB, "  .refine(isAbsolute, 'must be an absolute path')\n", ''),
  ('schema: accept a Google Workspace mimeType', SCHEMA, "      .refine((mimeType) => !isGoogleNative(mimeType), 'must not be a Google Workspace type')\n", ''),
]
def run():
    p = subprocess.run(CMD, cwd=root, capture_output=True, text=True, timeout=600)
    out = re.sub(r'\x1b\[[0-9;]*m', '', p.stdout + p.stderr)
    return p.returncode, out
def git(*a): return subprocess.run(['git', '-C', str(root), *a], capture_output=True, text=True).stdout.strip()
print('# Mutation probe of the create_file_from_path tests')
print(f'base: {git("rev-parse", "HEAD")}; each mutant changes one fragment of the source in a throwaway checkout, then runs')
print('  ' + ' '.join(CMD))
print('A mutant the tests fail is KILLED; one they pass SURVIVED. bun test does not type-check, so each mutant is judged by behaviour alone.')
code, out = run()
print('\n## Unmutated')
print('\n'.join(l for l in out.splitlines() if re.search(r'^\s*\d+ (pass|fail)|^Ran |expect\(\) calls', l)))
print(f'exit {code}')
assert code == 0
killed = survived = 0
survivors = []
for title, rel, old, new in MUTANTS:
    f = root / rel
    src = f.read_text()
    assert src.count(old) == 1, (title, src.count(old))
    f.write_text(src.replace(old, new))
    try:
        code, out = run()
    finally:
        subprocess.run(['git', '-C', str(root), 'checkout', '--', rel], check=True)
    print(f'\n## Mutant: {title}  ({rel})')
    for l in old.rstrip('\n').splitlines(): print('-' + l)
    for l in new.rstrip('\n').splitlines(): print('+' + l)
    for l in out.splitlines():
        if l.startswith('(fail)') or re.search(r'^\s*\d+ (pass|fail)$', l): print(l)
    if code != 0: killed += 1; print(f'exit {code} => KILLED')
    else: survived += 1; survivors.append(title); print('exit 0 => SURVIVED')
assert git('status', '--porcelain', '--untracked-files=no') == ''
print(f'\n## Result: {len(MUTANTS)} mutants, {killed} killed, {survived} survived' + (': ' + '; '.join(survivors) if survivors else ''))
