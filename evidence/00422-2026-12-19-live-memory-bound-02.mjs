// Memory bound of create_file_from_path over stdio MCP: the server's peak resident memory
// (VmHWM in /proc/<pid>/status) after a 20-byte upload and after a 256 MiB upload.
// Usage: node live-memory.mjs <worktree> <workdir>
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const [worktree, workdir] = process.argv.slice(2);
const sdk = path.join(worktree, 'node_modules/@modelcontextprotocol/sdk/dist/esm');
const { Client } = await import(path.join(sdk, 'client/index.js'));
const { StdioClientTransport } = await import(path.join(sdk, 'client/stdio.js'));

const redact = (text) =>
  String(text)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/"displayName":"[^"]*"/g, '"displayName":"<redacted>"')
    .replace(/"photoLink":"[^"]*"/g, '"photoLink":"<redacted>"')
    .replace(/0A[\w-]{11}Uk9PVA/g, '<my-drive-root>')
    .replaceAll(os.homedir(), '~');
const say = (...lines) => console.log(redact(lines.join('\n')));
const failures = [];
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};
const md5 = (file) =>
  new Promise((resolve, reject) => {
    const hash = createHash('md5');
    createReadStream(file).on('data', (d) => hash.update(d)).on('end', () => resolve(hash.digest('hex'))).on('error', reject);
  });
const peakKiB = async (pid) => Number(/VmHWM:\s+(\d+) kB/.exec(await readFile(`/proc/${pid}/status`, 'utf8'))[1]);

/** One fresh server process: upload `file`, check it, delete it, and report the server's peak RSS. */
async function run(label, file) {
  say('', `## ${label}`);
  const transport = new StdioClientTransport({
    command: 'node',
    args: [path.join(worktree, 'dist/drive/index.js')],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_ACCOUNT: 'agents' },
    stderr: 'inherit',
  });
  const client = new Client({ name: 'issue-422-memory-pass', version: '0' });
  await client.connect(transport);
  const call = async (name, args) => {
    const started = Date.now();
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 900_000 });
    const text = (result.content ?? []).map((c) => c.text ?? '').join('\n');
    const ok = result.isError !== true;
    say(`> ${name} ${JSON.stringify(args)}`, `< ${ok ? 'ok' : 'isError'} in ${Date.now() - started} ms: ${ok ? JSON.stringify(result.structuredContent) : text}`);
    return { ok, data: result.structuredContent, text };
  };
  const size = (await stat(file)).size;
  const local = await md5(file);
  const before = await peakKiB(transport.pid);
  const made = await call('create_file_from_path', { path: file, description: 'issue 422 memory pass; disposable' });
  const after = await peakKiB(transport.pid);
  check('upload succeeded with the local size', made.ok && made.data?.fileSize === String(size), `${made.data?.fileSize} vs ${size}`);
  const revisions = await call('list_revisions', { fileId: made.data.id });
  check('md5Checksum equals the local md5', revisions.data?.revisions?.at(-1)?.md5Checksum === local, local);
  const deleted = await call('delete_file', { fileId: made.data.id });
  const gone = await call('get_file_metadata', { fileId: made.data.id });
  check('deleted and gone', deleted.ok && !gone.ok && /not found/i.test(gone.text));
  say(`  server pid ${transport.pid}: peak resident memory ${before} KiB before the call, ${after} KiB after it`);
  await client.close();
  return { size, before, after };
}

await rm(workdir, { recursive: true, force: true });
await mkdir(workdir, { recursive: true });
say(`# create_file_from_path memory bound, ${new Date().toISOString()}`);
say(`code under test: ${execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every fixture below is made and removed by this pass');
say('redacted: email addresses, the account holder display name, the profile photo link, and the My Drive root ID');

const small = path.join(workdir, 'issue-422-small.txt');
await writeFile(small, 'issue 422 live pass\n');
const large = path.join(workdir, 'issue-422-256mib.bin');
execFileSync('sh', ['-c', `head -c ${256 * 1024 * 1024} /dev/urandom > '${large}'`]);

const s = await run('A. 20-byte file (baseline process)', small);
const l = await run('B. 256 MiB file (32 chunks of 8 MiB)', large);

const MiB = (kib) => (kib / 1024).toFixed(1);
say('', '## Comparison');
say(`  file size:        ${s.size} bytes vs ${l.size} bytes (${l.size / 1024 / 1024} MiB)`);
say(`  server peak RSS:  ${MiB(s.after)} MiB vs ${MiB(l.after)} MiB; the 256 MiB upload cost ${MiB(l.after - s.after)} MiB more`);
check('the 256 MiB upload raised the peak by less than 64 MiB (a quarter of the file)', l.after - s.after < 64 * 1024, `${MiB(l.after - s.after)} MiB`);
await rm(workdir, { recursive: true, force: true });
say('', `## Result: ${failures.length === 0 ? 'every check passed' : `${failures.length} FAILED: ${failures.join('; ')}`}`);
process.exit(failures.length === 0 ? 0 : 1);
