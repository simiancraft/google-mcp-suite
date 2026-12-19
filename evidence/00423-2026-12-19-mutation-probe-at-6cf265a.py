#!/usr/bin/env python3
"""Mutation probe for export_file: change one thing in the new code at a time, in a throwaway
checkout of the head, and run the tests that cover the change. A mutant the tests fail on is
"killed"; one they pass on "survived". Usage: mutation-probe.py <throwaway checkout>"""
import subprocess, sys, re
root = sys.argv[1]
SAVE = 'src/drive/lib/save.ts'
HANDLER = 'src/drive/methods/export_file/handler.ts'
TESTS = ['src/drive/lib/save.test.ts', 'src/drive/methods/export_file']
EXPORT_CALL = """  const { data } = await drive.files.export(
    { fileId: args.fileId, mimeType: args.mimeType },
    { responseType: 'stream' },
  );
"""
DEST = "  const destination = await saveDestination(args.savePath);\n"
MUTANTS = [
  ('saveDestination skips the shared path guard', SAVE,
   'const destination = await permittedFilePath(requested);', 'const destination = requested;'),
  ('saveDestination accepts a directory', SAVE,
   'if (existing?.isDirectory()) {', 'if (false) {'),
  ('savePath accepts a relative path', SAVE,
   "  .refine(isAbsolute, 'must be an absolute path')\n", ''),
  ('saveContent writes straight to the destination, with no .part file', SAVE,
   "const partial = join(directory, `.google-mcp-${randomUUID()}.part`);", 'const partial = destination;'),
  ('saveContent never renames the .part file over the destination', SAVE,
   '    await rename(partial, destination);\n', ''),
  ('saveContent leaves the .part file behind on failure', SAVE,
   '    await rm(partial, { force: true }).catch(() => undefined);\n', ''),
  ('saveContent returns a receipt when the transfer failed', SAVE,
   '    content.destroy();\n', '    return { path: destination, mimeType, size: 0 };\n    content.destroy();\n'),
  ('saveContent does not close the stream on failure', SAVE,
   '    content.destroy();\n', ''),
  ('the receipt reports the wrong size', SAVE,
   'size: file.bytesWritten', 'size: 0'),
  ("the .part file is opened with 'w' instead of 'wx'", SAVE,
   "{ flags: 'wx' }", "{ flags: 'w' }"),
  ('saveContent does not listen for a source error while the directory is made', SAVE,
   """  content.once('error', (error: unknown) => {
    early = { error };
  });
""", ''),
  ('saveContent hears a source error while the directory is made, and does not throw it', SAVE,
   '    if (early) throw early.error;\n', ''),
  ('the handler asks Drive for a buffered body, not a stream', HANDLER,
   "    { responseType: 'stream' },\n", '    {},\n'),
  ('the handler calls Drive before checking the destination', HANDLER,
   DEST + "  // No suite cap applies: the bytes stream to disk, never into a JSON string,\n  // and Drive's own export limit (10 MB) refuses anything larger.\n" + EXPORT_CALL,
   EXPORT_CALL + DEST),
  ('the handler writes the path it was given, not the resolved one', HANDLER,
   'return saveContent(destination, data, args.mimeType);', 'return saveContent(args.savePath, data, args.mimeType);'),
  ('the handler skips the destination check', HANDLER,
   'const destination = await saveDestination(args.savePath);', 'const destination = args.savePath;'),
  ('the handler asks Drive for a fixed format, not the one requested', HANDLER,
   '{ fileId: args.fileId, mimeType: args.mimeType }', "{ fileId: args.fileId, mimeType: 'application/pdf' }"),
  ('the receipt reports a fixed MIME type', HANDLER,
   'return saveContent(destination, data, args.mimeType);', "return saveContent(destination, data, 'application/octet-stream');"),
]
def run(*cmd):
  return subprocess.run(cmd, cwd=root, capture_output=True, text=True)
def tests():
  r = run('bun', 'test', *TESTS)
  out = r.stdout + r.stderr
  p = re.search(r'^\s*(\d+) pass', out, re.M); f = re.search(r'^\s*(\d+) fail', out, re.M)
  failed = [re.sub(r'\s*\[[\d.]+ms\]$', '', l.strip()[len('(fail) '):]) for l in out.splitlines() if l.strip().startswith('(fail)')]
  return r.returncode, int(p.group(1)) if p else 0, int(f.group(1)) if f else 0, failed
print('# export_file mutation probe')
print('head:', run('git', 'rev-parse', 'HEAD').stdout.strip())
print('bun:', run('bun', '--version').stdout.strip())
print('tests run for every mutant: bun test', ' '.join(TESTS))
code, p, f, _ = tests()
print(f'\n## Baseline, unmodified: exit {code}, {p} pass, {f} fail')
assert code == 0 and run('git', 'status', '--porcelain', '--untracked-files=no').stdout == ''
killed = survived = 0
for i, (label, file, old, new) in enumerate(MUTANTS, 1):
  src = open(f'{root}/{file}').read()
  assert src.count(old) == 1, (label, src.count(old))
  open(f'{root}/{file}', 'w').write(src.replace(old, new))
  diff = run('git', 'diff', '--unified=0', '--', file).stdout
  code, p, f, failed = tests()
  run('git', 'checkout', '--', file)
  verdict = 'KILLED' if code != 0 and f > 0 else 'SURVIVED'
  killed += verdict == 'KILLED'; survived += verdict == 'SURVIVED'
  print(f'\n## Mutant {i}: {label}')
  print('\n'.join(l for l in diff.splitlines() if l.startswith(('+', '-', '@@')) and not l.startswith(('+++', '---'))))
  print(f'{verdict}: exit {code}, {p} pass, {f} fail')
  for name in failed: print(f'  fails: {name}')
code, p, f, _ = tests()
print(f'\n## Baseline again, after restoring: exit {code}, {p} pass, {f} fail; tracked changes: {len(run("git", "status", "--porcelain", "--untracked-files=no").stdout.splitlines())}')
print(f'\n## Result\n{killed} of {len(MUTANTS)} mutants killed, {survived} survived')
