// Offline: the built create_file_from_path handler against paths that are not regular files.
// The transport is a stub that counts requests; nothing here contacts Drive.
// Usage: node special-files.mjs <worktree> <workdir>
import { execFileSync } from 'node:child_process';
import { mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';

const [worktree, workdir] = process.argv.slice(2);
const { handler } = await import(path.join(worktree, 'dist/drive/methods/create_file_from_path/handler.js'));
const { schema } = await import(path.join(worktree, 'dist/drive/methods/create_file_from_path/schema.js'));

let requests = [];
const transport = {
  request: async (options) => {
    requests.push(`${options.method} ${options.headers['Content-Range'] ?? ''}`.trim());
    if (options.method === 'POST') return { status: 200, headers: new Headers({ location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=stub' }), data: null };
    return { status: 200, headers: new Headers(), data: { id: 'stub-id', name: 'stub' } };
  },
};
const drive = { context: { _options: { auth: transport } } };
const failures = [];
const check = (label, ok, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};

await rm(workdir, { recursive: true, force: true });
await mkdir(workdir, { recursive: true });
const fifo = path.join(workdir, 'pipe');
execFileSync('mkfifo', [fifo]);
const linkToFifo = path.join(workdir, 'link-to-pipe');
await symlink(fifo, linkToFifo);
const sock = path.join(workdir, 'socket');
const server = net.createServer();
await new Promise((resolve) => server.listen(sock, resolve));
const regular = path.join(workdir, 'regular.txt');
await writeFile(regular, 'hello');

console.log('# create_file_from_path against special files, offline (stub transport)');
console.log(`code under test: ${execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it; node ${process.version}, ${process.platform})`);

async function attempt(label, target, env) {
  const saved = process.env.GOOGLE_MCP_FILES_DIR;
  if (env === undefined) delete process.env.GOOGLE_MCP_FILES_DIR;
  else process.env.GOOGLE_MCP_FILES_DIR = env;
  requests = [];
  const started = performance.now();
  const bound = new Promise((resolve) => setTimeout(() => resolve({ pending: true }), 2000).unref());
  const outcome = await Promise.race([
    handler(drive, schema.input.parse({ path: target })).then((file) => ({ file }), (error) => ({ error: error.message })),
    bound,
  ]);
  const ms = (performance.now() - started).toFixed(1);
  console.log(`\n## ${label}: ${target}${env === undefined ? '' : `   (GOOGLE_MCP_FILES_DIR=${env})`}`);
  console.log(`  ${outcome.pending ? 'STILL PENDING after 2000 ms' : outcome.error ? `threw in ${ms} ms: ${outcome.error}` : `returned in ${ms} ms: ${JSON.stringify(outcome.file)}`}`);
  console.log(`  requests to the transport: ${requests.length}${requests.length ? `: ${requests.join(' | ')}` : ''}`);
  if (saved === undefined) delete process.env.GOOGLE_MCP_FILES_DIR;
  else process.env.GOOGLE_MCP_FILES_DIR = saved;
  return { ...outcome, ms: Number(ms), requests: [...requests] };
}
const refusedFast = (label, r, pattern) => {
  check(`${label}: refused without waiting`, r.error !== undefined && r.ms < 1000, `${r.ms} ms`);
  check(`${label}: the error is ${pattern}`, pattern.test(r.error ?? ''));
  check(`${label}: no request was sent`, r.requests.length === 0);
};

refusedFast('a FIFO with no writer', await attempt('A FIFO with no writer', fifo), /not a regular file/);
refusedFast('the same FIFO inside GOOGLE_MCP_FILES_DIR', await attempt('The same FIFO, inside the permitted directory', fifo, workdir), /not a regular file/);
refusedFast('a symlink to the FIFO', await attempt('A symlink to the FIFO', linkToFifo), /not a regular file/);
refusedFast('a character device', await attempt('A character device', '/dev/zero'), /not a regular file/);
refusedFast('another character device', await attempt('Another character device', '/dev/null'), /not a regular file/);
refusedFast('a Unix socket', await attempt('A Unix socket', sock), /ENXIO|not a regular file/);
refusedFast('a directory', await attempt('A directory', workdir), /not a regular file/);
const ok = await attempt('Control: a regular 5-byte file still uploads', regular);
check('control: the regular file is sent as one session and one chunk', ok.file?.id === 'stub-id' && JSON.stringify(ok.requests) === JSON.stringify(['POST', 'PUT bytes 0-4/5']), ok.requests.join(' | '));

server.close();
await rm(workdir, { recursive: true, force: true });
console.log(`\n## Result: ${failures.length === 0 ? 'every check passed' : `${failures.length} FAILED: ${failures.join('; ')}`}`);
process.exit(failures.length === 0 ? 0 : 1);
