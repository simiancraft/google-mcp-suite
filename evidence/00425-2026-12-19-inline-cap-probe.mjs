// Where an inline revision over the cap is refused, at the built head.
// A. The built upload_file_revision handler, called directly with a stub Drive client (no network).
// B. The built server over stdio MCP, with a file ID that does not exist (reads only).
// C. The built google-mcp-host over Streamable HTTP on a loopback port of its own, same file ID.
// Usage: node inline-cap-probe.mjs <checkout with dist built from the head> <free port>
// Nothing in Drive is created or changed: B and C reach Drive only with a read of a missing file.
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [worktree, port] = process.argv.slice(2);
const sdk = path.join(worktree, 'node_modules/@modelcontextprotocol/sdk/dist/esm');
const { Client } = await import(path.join(sdk, 'client/index.js'));
const { StdioClientTransport } = await import(path.join(sdk, 'client/stdio.js'));
const { StreamableHTTPClientTransport } = await import(path.join(sdk, 'client/streamableHttp.js'));
const { STDIO_DEFAULT_MAX_BUFFER_SIZE } = await import(path.join(sdk, 'shared/stdio.js'));
const { handler } = await import(path.join(worktree, 'dist/drive/tools/upload_file_revision/handler.js'));

const say = (...lines) => console.log(lines.join('\n').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>').replaceAll(os.homedir(), '~'));
const failures = [];
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};
const MiB = 1024 * 1024;
const CAP = 25 * MiB;
const FILE = 'issue-425-no-such-file';
const args = (bytes) => ({ fileId: FILE, contentMimeType: 'application/octet-stream', base64Content: Buffer.alloc(bytes, 7).toString('base64') });

say(`# upload_file_revision: where content over the inline cap is refused, ${new Date().toISOString()}`);
say(`code under test: ${execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it; node ${process.version})`);

// ---- A. The handler itself
say('', '## A. The built handler, called directly with a stub Drive client');
function stub() {
  const calls = [];
  const drive = {
    files: {
      get: async (p) => (calls.push(['files.get', p.fileId]), { data: { mimeType: 'application/octet-stream' } }),
      update: async (p) => (calls.push(['files.update', p.fileId]), { data: { headRevisionId: 'R2', capabilities: { canDownload: true } } }),
    },
    revisions: { get: async (p) => (calls.push(['revisions.get', p.revisionId]), { data: { mimeType: 'application/octet-stream' } }) },
  };
  return { drive, calls };
}
const sentence = `Revision content is ${CAP + 1} bytes; this server caps revision uploads at ${CAP} bytes (25 MiB). For larger transfers, use update_file_from_path.`;
for (const [label, input] of [
  [`base64Content of ${CAP + 1} bytes`, { fileId: 'F1', contentMimeType: 'application/octet-stream', base64Content: randomBytes(CAP + 1).toString('base64') }],
  [`textContent of ${CAP + 1} UTF-8 bytes (${CAP / 2} two-byte characters and one more byte)`, { fileId: 'F1', contentMimeType: 'text/plain', textContent: `${'é'.repeat(CAP / 2)}a` }],
]) {
  const { drive, calls } = stub();
  const message = await handler(drive, input).then(() => 'NOT REFUSED', (e) => e.message);
  say(`> handler(${label})`, `< ${message}`);
  check('refused with exactly the sentence naming update_file_from_path', message === sentence);
  check('no mention of the retired #38 pointer', !/issues\/38|deferred/.test(message));
  check('before any Drive call', calls.length === 0, `${calls.length} calls`);
}
{
  const { drive, calls } = stub();
  const result = await handler(drive, { fileId: 'F1', contentMimeType: 'application/octet-stream', base64Content: Buffer.alloc(CAP).toString('base64') }).then((r) => JSON.stringify(r), (e) => `THREW ${e.message}`);
  say(`> handler(base64Content of exactly ${CAP} bytes)`, `< ${result}   calls: ${calls.map((c) => c[0]).join(', ')}`);
  check('content of exactly 25 MiB is accepted: the cap is where it was', result.startsWith('{"id":"R2"') && calls.map((c) => c[0]).join() === 'files.get,files.update,revisions.get');
}

/** Send one inline revision of `bytes` decoded bytes for a missing file; report how it was answered. */
async function send(client, bytes) {
  const request = args(bytes);
  const wire = JSON.stringify(request).length;
  const started = Date.now();
  try {
    const result = await client.callTool({ name: 'upload_file_revision', arguments: request }, undefined, { timeout: 120_000 });
    const text = (result.content ?? []).map((c) => c.text ?? '').join(' ');
    say(`> upload_file_revision {fileId: "${FILE}", base64Content: ${bytes} bytes decoded, ${wire} characters of JSON arguments}`, `< answered in ${Date.now() - started} ms, isError ${result.isError === true}: ${text.slice(0, 300)}`);
    return { answered: true, text };
  } catch (error) {
    say(`> upload_file_revision {fileId: "${FILE}", base64Content: ${bytes} bytes decoded, ${wire} characters of JSON arguments}`, `< NO TOOL ANSWER in ${Date.now() - started} ms: ${String(error.message).slice(0, 300)}`);
    return { answered: false, text: String(error.message) };
  }
}

// ---- B. stdio
say('', '## B. The built server over stdio (dist/drive/index.js), bound to the test account');
say(`the MCP SDK's stdio reader holds at most STDIO_DEFAULT_MAX_BUFFER_SIZE = ${STDIO_DEFAULT_MAX_BUFFER_SIZE} bytes (${STDIO_DEFAULT_MAX_BUFFER_SIZE / MiB} MiB); src/lib/server.ts passes it no other limit`);
async function overStdio(bytes) {
  const transport = new StdioClientTransport({ command: 'node', args: [path.join(worktree, 'dist/drive/index.js')], env: { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_ACCOUNT: 'agents' }, stderr: 'pipe' });
  let stderr = '';
  transport.stderr?.on('data', (d) => (stderr += d));
  transport.onerror = () => {};
  const client = new Client({ name: 'issue-425-inline-cap-probe', version: '0' });
  await client.connect(transport);
  let exit;
  transport._process?.on('exit', (code, signal) => (exit = `code ${code}, signal ${signal}`));
  const outcome = await send(client, bytes);
  await delay(500);
  say(`  server process afterwards: ${exit === undefined ? 'still running' : `exited (${exit})`}; its stderr: ${stderr.trim() || '(empty)'}`);
  await client.close().catch(() => {});
  return { ...outcome, exited: exit !== undefined };
}
const stdio7 = await overStdio(7 * MiB);
check('7 MiB inline reaches the handler: Drive is asked for the file', stdio7.answered && /File not found/.test(stdio7.text));
const stdio8 = await overStdio(8 * MiB);
check('8 MiB inline (over 10 MiB of JSON) gets no tool answer: the connection closes', !stdio8.answered && /Connection closed/.test(stdio8.text));
check('and the server process has exited', stdio8.exited);
const stdioCap = await overStdio(CAP + 1);
check(`${CAP + 1} bytes inline gets no tool answer either: the cap refusal is not what the caller sees`, !stdioCap.answered && !stdioCap.text.includes('update_file_from_path'));

// ---- C. the host
say('', `## C. The built google-mcp-host (dist/host/index.js --account agents --port ${port}), a process of this probe's own`);
say(`src/host/host.ts defaults maxBodyBytes to ${/maxBodyBytes = ([^,]+),/.exec(await readFile(path.join(worktree, 'src/host/host.ts'), 'utf8'))?.[1]}`);
const token = randomBytes(24).toString('hex');
const host = spawn('node', [path.join(worktree, 'dist/host/index.js'), '--account', 'agents', '--port', port], { env: { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_HOST_TOKEN: token }, stdio: ['ignore', 'pipe', 'pipe'] });
let hostLog = '';
host.stdout.on('data', (d) => (hostLog += d));
host.stderr.on('data', (d) => (hostLog += d));
try {
  for (let i = 0; i < 50; i += 1) {
    const up = await fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.ok, () => false);
    if (up) break;
    await delay(200);
  }
  async function overHttp(bytes) {
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/agents/drive`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
    transport.onerror = () => {};
    const client = new Client({ name: 'issue-425-inline-cap-probe', version: '0' });
    await client.connect(transport);
    const outcome = await send(client, bytes);
    await client.close().catch(() => {});
    return outcome;
  }
  const http11 = await overHttp(11 * MiB);
  check('11 MiB inline reaches the handler: Drive is asked for the file', http11.answered && /File not found/.test(http11.text));
  const http12 = await overHttp(12 * MiB);
  check('12 MiB inline (over 16 MiB of JSON) is refused by the listener with HTTP 413, not by the handler', !http12.answered && /413|exceeds/.test(http12.text));
  const httpCap = await overHttp(CAP + 1);
  check(`${CAP + 1} bytes inline is refused by the listener too: the cap refusal is not what the caller sees`, !httpCap.answered && /413|exceeds/.test(httpCap.text) && !httpCap.text.includes('update_file_from_path'));
} finally {
  host.kill('SIGTERM');
  await new Promise((resolve) => host.once('exit', resolve));
  say(`  the probe's host process is stopped; port ${port} is released`);
}

say('', `## ${failures.length === 0 ? 'verdict PASS' : `verdict FAIL: ${failures.length} check(s) failed: ${failures.join('; ')}`}`);
if (failures.length) say('host log:', hostLog.slice(0, 2000).replaceAll(token, '<token>'));
process.exit(failures.length === 0 ? 0 : 1);
