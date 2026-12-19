// Smoke test of the built Photos entry points with fake credentials (no Google call is made).
// Usage: node smoke.mjs <repo-root> <fake-config-dir> <host-port>
import { spawn } from 'node:child_process';
import path from 'node:path';

const [root, dir, portArg] = process.argv.slice(2);
const port = Number(portArg);
const env = { ...process.env, GOOGLE_MCP_DIR: dir, GOOGLE_MCP_ACCOUNT: 'ci' };
const init = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '0' } },
};
const list = { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} };
const summarize = (tools) =>
  tools.map((t) => {
    const a = t.annotations ?? {};
    return `    ${t.name}  readOnly=${a.readOnlyHint} destructive=${a.destructiveHint} idempotent=${a.idempotentHint} openWorld=${a.openWorldHint}`;
  });

async function stdio(label, args) {
  console.log(`$ GOOGLE_MCP_ACCOUNT=ci node ${args.join(' ')}   # MCP over stdio`);
  const child = spawn('node', args.map((a, i) => (i === 0 ? path.join(root, a) : a)), { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '';
  const waiting = new Map();
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let nl = buffer.indexOf('\n');
    while (nl >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) {
        const message = JSON.parse(line);
        waiting.get(message.id)?.(message);
      }
      nl = buffer.indexOf('\n');
    }
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  const ask = (message) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${label}: no answer to ${message.method}; stderr: ${stderr}`)), 10000);
      waiting.set(message.id, (answer) => (clearTimeout(timer), resolve(answer)));
      child.stdin.write(`${JSON.stringify(message)}\n`);
    });
  const hello = await ask(init);
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  const tools = await ask(list);
  console.log(`  initialize -> serverInfo ${JSON.stringify(hello.result.serverInfo)}, protocolVersion ${hello.result.protocolVersion}`);
  console.log(`  initialize -> instructions present: ${typeof hello.result.instructions === 'string' && hello.result.instructions.length > 0}`);
  console.log(`  tools/list -> ${tools.result.tools.length} tools`);
  for (const line of summarize(tools.result.tools)) console.log(line);
  child.kill();
  console.log();
}

async function run(args) {
  console.log(`$ node ${args.join(' ')}`);
  const child = spawn('node', args.map((a, i) => (i === 0 ? path.join(root, a) : a)), { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (c) => (out += c));
  child.stderr.on('data', (c) => (out += c));
  const code = await new Promise((resolve) => child.on('close', resolve));
  console.log(out.trimEnd().split('\n').map((l) => `  ${l}`).join('\n'));
  console.log(`  [exit ${code}]\n`);
}

async function http() {
  console.log(`$ GOOGLE_MCP_HOST_TOKEN=<fake> node dist/host/index.js --account ci --port ${port}   # Streamable HTTP, loopback`);
  const child = spawn('node', [path.join(root, 'dist/host/index.js'), '--account', 'ci', '--port', String(port)], {
    env: { ...env, GOOGLE_MCP_HOST_TOKEN: 'smoke-token' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (c) => (log += c));
  child.stderr.on('data', (c) => (log += c));
  try {
    const base = `http://127.0.0.1:${port}`;
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const auth = { ...headers, authorization: 'Bearer smoke-token' };
    let up = false;
    for (let i = 0; i < 50 && !up; i++) {
      await new Promise((r) => setTimeout(r, 200));
      up = await fetch(`${base}/ci/photos`, { method: 'POST', headers, body: JSON.stringify(init) }).then(() => true, () => false);
    }
    if (!up) throw new Error(`host did not start: ${log}`);
    const body = async (res) => {
      const text = await res.text();
      const data = text.split('\n').find((l) => l.startsWith('data: '));
      return JSON.parse(data ? data.slice(6) : text);
    };
    const anonymous = await fetch(`${base}/ci/photos`, { method: 'POST', headers, body: JSON.stringify(init) });
    console.log(`  POST /ci/photos initialize, no bearer token -> HTTP ${anonymous.status}`);
    const hello = await fetch(`${base}/ci/photos`, { method: 'POST', headers: auth, body: JSON.stringify(init) });
    const session = hello.headers.get('mcp-session-id');
    const helloBody = await body(hello);
    console.log(`  POST /ci/photos initialize, bearer token -> HTTP ${hello.status}, serverInfo ${JSON.stringify(helloBody.result.serverInfo)}`);
    const sessionHeaders = { ...auth, 'mcp-session-id': session, 'mcp-protocol-version': helloBody.result.protocolVersion };
    await fetch(`${base}/ci/photos`, { method: 'POST', headers: sessionHeaders, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
    const tools = await fetch(`${base}/ci/photos`, { method: 'POST', headers: sessionHeaders, body: JSON.stringify(list) });
    const toolsBody = await body(tools);
    console.log(`  POST /ci/photos tools/list -> HTTP ${tools.status}, ${toolsBody.result.tools.length} tools`);
    for (const line of summarize(toolsBody.result.tools)) console.log(line);
    const gmail = await fetch(`${base}/ci/gmail`, { method: 'POST', headers: auth, body: JSON.stringify(init) });
    console.log(`  POST /ci/gmail initialize, bearer token -> HTTP ${gmail.status}   (control: an already published service)`);
    const unknown = await fetch(`${base}/ci/nosuchservice`, { method: 'POST', headers: auth, body: JSON.stringify(init) });
    console.log(`  POST /ci/nosuchservice initialize, bearer token -> HTTP ${unknown.status}   (control: an unregistered service)`);
  } finally {
    child.kill();
    await new Promise((resolve) => child.on('close', resolve));
    console.log('  host stopped\n');
  }
}

await stdio('bin', ['dist/photos/index.js']);
await stdio('dispatch', ['dist/suite/index.js', 'photos']);
await run(['dist/suite/index.js', 'help']);
await http();
