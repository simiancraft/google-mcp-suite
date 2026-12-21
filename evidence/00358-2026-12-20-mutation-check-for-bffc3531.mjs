// Mutation check for Chat's upload_media and download_media.
// Usage: node mutation-check.mjs <clean checkout> <bun binary>
//
// Each mutant is one deliberate defect written into a source file of the
// change. After each, `bun test src/chat` runs; a mutant is KILLED when the
// run fails, and SURVIVED when every test still passes (no test notices the
// defect). A mutant whose text was not found is reported as NOT APPLIED and
// never counted as a survivor. The checkout is restored with
// `git checkout -- .` after every mutant and must be clean at the end.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [root, bun] = process.argv.slice(2);
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const env = { ...process.env };
for (const key of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'AGENT']) delete env[key];

function runTests() {
  const out = spawnSync(bun, ['test', 'src/chat'], { cwd: root, env, encoding: 'utf8', timeout: 180_000 });
  const text = `${out.stdout}\n${out.stderr}`;
  // bun prints each failure twice (in place and in the closing summary).
  const failed = [...new Set([...text.matchAll(/^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/gm)].map((m) => m[1]))];
  const summary = (text.match(/^\s*(\d+) pass$/m)?.[1] ?? '?') + ' pass, ' + (text.match(/^\s*(\d+) fail$/m)?.[1] ?? '?') + ' fail';
  return { code: out.status, failed, summary };
}

const D = 'src/chat/methods/download_media/handler.ts';
const U = 'src/chat/methods/upload_media/handler.ts';
const DS = 'src/chat/methods/download_media/schema.ts';
const US = 'src/chat/methods/upload_media/schema.ts';
const DI = 'src/chat/methods/download_media/index.ts';
const UI = 'src/chat/methods/upload_media/index.ts';

// [id, what the defect is, file, [[find, replace], ...]]
const mutants = [
  ['D01', 'download: the byte count is never checked against a cap', D, [["    assertWithinCap(size, { limit, subject: 'Media', action });\n", '']]],
  ['D02', 'download: the cap is applied to each chunk, not to the running total', D, [['size += chunk.length;', 'size = chunk.length;']]],
  ['D03', 'download: inline data is bounded by the 200 MiB file cap, not 25 MiB', D, [["bounded(body, MAX_DOWNLOAD_BYTES, 'base64 downloads')", "bounded(body, MAX_MEDIA_BYTES, 'base64 downloads')"]]],
  ['D04', 'download: a saved download has no effective cap', D, [["bounded(body, MAX_MEDIA_BYTES, 'file downloads')", "bounded(body, Number.MAX_SAFE_INTEGER, 'file downloads')"]]],
  ['D05', 'download: a directory at savePath is not refused up front', D, [['if (existing?.isDirectory()) {', 'if (false) {']]],
  ['D06', 'download: savePath skips the shared path guard', D, [['const destination = await permittedFilePath(requested);', 'const destination = requested;']]],
  ['D07', 'download: bytes are written straight to savePath (the rule before 9aec4052)', D, [
    ['const partial = join(directory, `.google-mcp-${randomUUID()}.part`);', 'const partial = destination;'],
    ["createWriteStream(partial, { flags: 'wx' })", 'createWriteStream(partial)'],
  ]],
  ['D08', "download: no listener holds an 'error' the body emits before the pipeline starts", D, [["  body.once('error', (error: unknown) => {\n    early = { error };\n  });\n", '']]],
  ['D09', 'download: an early body error is held but never thrown', D, [['    if (early) throw early.error;\n', '']]],
  ['D10', 'download: the .part file is not removed when a transfer fails', D, [['    await rm(partial, { force: true }).catch(() => undefined);\n', '']]],
  ['D11', 'download: the response is not destroyed when saving fails', D, [['    body.destroy();\n', '']]],
  ['D12', "download: the .part file is opened without 'wx' (an existing name is followed or truncated)", D, [["{ flags: 'wx' }", "{ flags: 'w' }"]]],
  ['D13', 'download: alt=media is not sent', D, [["{ resourceName: args.resourceName, alt: 'media' }", '{ resourceName: args.resourceName }']]],
  ['D14', 'download: the response is not requested as a stream', D, [["{ responseType: 'stream' }", '{}']]],
  ['D15', 'download: the returned path is the path as given, not the resolved one', D, [['path: destination };', 'path: args.savePath };']]],
  ['D16', 'download: the reported size of a saved download is wrong', D, [['return file.bytesWritten;', 'return 0;']]],
  ['D17', 'download: data is base64url, not standard base64', D, [["bytes.toString('base64')", "bytes.toString('base64url')"]]],
  ['D18', 'download: the finished .part file is never renamed over savePath', D, [['    await rename(partial, destination);\n', '']]],
  ['D19', 'download: parent directories are not created', D, [['    await mkdir(directory, { recursive: true });\n', '']]],
  ['D20', 'download: the reported inline size is wrong', D, [['size: bytes.byteLength,', 'size: 0,']]],
  ['U01', 'upload: the path is opened with a blocking open (the rule before 3c10b137)', U, [['constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)', 'constants.O_RDONLY']]],
  ['U02', 'upload: a path that is not a regular file is not refused', U, [['if (!stats.isFile()) throw', 'if (false) throw']]],
  ['U03', 'upload: the file size is not checked before the read', U, [['    assertWithinCap(stats.size, fileCap);\n', '']]],
  // U04 and U15 of the earlier run mutated the size re-check after readFile(); bffc3531 removed
  // that code, so they are retired and U16 to U25 take their place.
  ['U16', 'upload: the file is read whole with readFile() and its size checked afterwards (the code before bffc3531)', U, [['    return await readWithinLimit(file, path);\n', '    const bytes = await file.readFile();\n    assertWithinCap(bytes.byteLength, fileCap);\n    return [bytes];\n']]],
  ['U17', 'upload: a file that grew over the limit is not refused by the read (what was read is uploaded)', U, [['  throw new Error(\n    `Attachment file ${path} grew past', '  return pieces;\n  throw new Error(\n    `Attachment file ${path} grew past']]],
  ['U18', 'upload: the read asks for two bytes past the limit, not one', U, [['MAX_MEDIA_BYTES + 1 - total', 'MAX_MEDIA_BYTES + 2 - total']]],
  ['U19', 'upload: the read stops at the limit without the byte that tells a full file from a longer one', U, [['total <= MAX_MEDIA_BYTES; total += PIECE_BYTES', 'total < MAX_MEDIA_BYTES; total += PIECE_BYTES']]],
  ['U20', 'upload: the size is checked neither before the read nor by it', U, [['    assertWithinCap(stats.size, fileCap);\n', ''], ['  throw new Error(\n    `Attachment file ${path} grew past', '  return pieces;\n  throw new Error(\n    `Attachment file ${path} grew past']]],
  ['U21', 'upload: one buffer of the whole limit plus one is allocated up front, whatever the file holds', U, [['const PIECE_BYTES = 1024 * 1024;', 'const PIECE_BYTES = MAX_MEDIA_BYTES + 1;']]],
  ['U22', 'upload: a read that returns fewer bytes than asked is taken as the end of the file', U, [['      if (bytesRead === 0) return [...pieces, piece.subarray(0, filled)];\n      filled += bytesRead;\n', '      filled += bytesRead;\n      if (filled < piece.length) return [...pieces, piece.subarray(0, filled)];\n']]],
  ['U23', 'upload: every read starts at the beginning of the file, not where the last one ended', U, [['piece.length - filled, null)', 'piece.length - filled, 0)']]],
  ['U24', 'upload: the last, partly filled piece is dropped', U, [['return [...pieces, piece.subarray(0, filled)];', 'return pieces;']]],
  ['U25', 'upload: the last piece is sent whole, with the bytes after the end of the file', U, [['return [...pieces, piece.subarray(0, filled)];', 'return [...pieces, piece];']]],
  ['U05', 'upload: base64Content is bounded by the 200 MiB file cap, not 25 MiB', U, [["      limit: MAX_DOWNLOAD_BYTES,\n      subject: 'Attachment content',", "      limit: MAX_MEDIA_BYTES,\n      subject: 'Attachment content',"]]],
  ['U06', 'upload: path skips the shared path guard', U, [['await open(await permittedFilePath(path), OPEN_FLAGS)', 'await open(path, OPEN_FLAGS)']]],
  ['U07', 'upload: the default media type is not application/octet-stream', U, [["args.mimeType ?? 'application/octet-stream'", "args.mimeType ?? 'text/plain'"]]],
  ['U08', 'upload: the media body is a Buffer, not a stream', U, [['body: Readable.from(bytes)', 'body: Buffer.concat(bytes)']]],
  ['U09', 'upload: the filename is not sent', U, [['requestBody: { filename: args.filename },', 'requestBody: {},']]],
  ['U10', 'upload: the opened file is never closed', U, [['    await file.close();\n', '']]],
  ['U11', 'upload: the file cap is twice the Chat limit', U, [['const fileCap = {\n  limit: MAX_MEDIA_BYTES,', 'const fileCap = {\n  limit: MAX_MEDIA_BYTES * 2,']]],
  ['U12', 'upload: the parent sent is not the parent given', U, [['parent: args.parent,', "parent: 'spaces/other',"]]],
  ['U13', 'upload: the supplied media type is ignored', U, [["args.mimeType ?? 'application/octet-stream'", "'application/octet-stream'"]]],
  ['U14', 'upload: attachmentUploadToken is dropped from the result', U, [['          attachmentUploadToken: ref.attachmentUploadToken ?? undefined,\n', '']]],
  ['S01', 'upload schema: both or neither of base64Content and path are accepted', US, [['(base64Content === undefined) !== (path === undefined)', 'true']]],
  ['S02', 'upload schema: parent accepts anything under spaces/', US, [['.regex(/^spaces\\/[^/]+$/,', '.regex(/^spaces\\//,']]],
  ['S03', 'upload schema: a relative path is accepted', US, [[".refine(isAbsolute, 'must be an absolute path')", '']]],
  ['S04', 'upload schema: a MIME type with parameters is accepted', US, [['.regex(/^[\\w.+-]+\\/[\\w.+-]+$/,', '.regex(/^.+$/,']]],
  ['S05', 'upload schema: filename may be empty', US, [["      filename: z\n        .string()\n        .min(1)", '      filename: z\n        .string()']]],
  ['S06', 'download schema: a relative savePath is accepted', DS, [[".refine(isAbsolute, 'must be an absolute path')", '']]],
  ['S07', 'download schema: resourceName may be empty', DS, [['    resourceName: z\n      .string()\n      .min(1)', '    resourceName: z\n      .string()']]],
  ['L01', 'limits: the Chat media cap is 100 MiB', 'src/chat/lib/limits.ts', [['200 * 1024 * 1024', '100 * 1024 * 1024']]],
  ['I01', 'download_media is not marked read-only', DI, [['readOnlyHint: true,', 'readOnlyHint: false,']]],
  ['I02', 'download_media is not marked idempotent', DI, [['idempotentHint: true,', 'idempotentHint: false,']]],
  ['I03', 'upload_media is marked idempotent', UI, [['idempotentHint: false,', 'idempotentHint: true,']]],
  ['I04', 'upload_media is marked open-world', UI, [['openWorldHint: false,', 'openWorldHint: true,']]],
  ['I05', 'download_media points at the wrong reference page', DI, [['rest/v1/media/download', 'rest/v1/media/upload']]],
  ['R01', 'registry: upload_media is not registered', 'src/chat/methods/registry.ts', [['{ download_media, upload_media }', '{ download_media }']]],
];

console.log(`head: ${git('rev-parse', 'HEAD')}`);
console.log(`bun: ${execFileSync(bun, ['--version'], { encoding: 'utf8' }).trim()}`);
if (git('status', '--porcelain') !== '') throw new Error('checkout is not clean');
const base = runTests();
console.log(`baseline: bun test src/chat -> exit ${base.code}, ${base.summary}`);
if (base.code !== 0) throw new Error('baseline is not green');
console.log();

const tally = { KILLED: 0, SURVIVED: 0, 'NOT APPLIED': 0 };
const survivors = [];
for (const [id, what, file, edits] of mutants) {
  const path = join(root, file);
  let source = readFileSync(path, 'utf8');
  let applied = true;
  for (const [find, replace] of edits) {
    if (source.split(find).length !== 2) applied = false;
    source = source.replace(find, replace);
  }
  let outcome;
  let detail = '';
  if (!applied) {
    outcome = 'NOT APPLIED';
  } else {
    writeFileSync(path, source);
    const run = runTests();
    outcome = run.code === 0 ? 'SURVIVED' : 'KILLED';
    detail = run.code === 0 ? run.summary : `${run.summary}${run.code === null ? ' (run timed out)' : ''}`;
    if (run.code !== 0) for (const name of run.failed.slice(0, 4)) detail += `\n        (fail) ${name}`;
    if (run.failed.length > 4) detail += `\n        ... and ${run.failed.length - 4} more`;
    git('checkout', '--', '.');
  }
  tally[outcome] += 1;
  if (outcome === 'SURVIVED') survivors.push(`${id} ${what}`);
  console.log(`${id}  ${outcome.padEnd(11)}  ${what}  [${file}]\n        ${detail}`);
}
console.log();
console.log(`mutants: ${mutants.length}; killed ${tally.KILLED}; survived ${tally.SURVIVED}; not applied ${tally['NOT APPLIED']}`);
for (const line of survivors) console.log(`survivor: ${line}`);
console.log(`checkout clean at the end: ${git('status', '--porcelain') === '' ? 'yes' : 'NO'}`);
