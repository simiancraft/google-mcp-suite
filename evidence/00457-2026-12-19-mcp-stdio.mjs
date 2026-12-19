// Minimal MCP stdio client: newline-delimited JSON-RPC against a built server bin.
// No SDK on the client side, so what it records is what the server put on the wire.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export async function connect(bin, account) {
  const child = spawn('node', [bin], {
    env: { ...process.env, GOOGLE_MCP_ACCOUNT: account },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  const pending = new Map();
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line);
    const waiter = pending.get(msg.id);
    if (waiter) { pending.delete(msg.id); waiter(msg); }
  });
  let id = 0;
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const myId = ++id;
      const timer = setTimeout(() => reject(new Error(`timeout: ${method}\n${stderr}`)), 120000);
      pending.set(myId, (msg) => { clearTimeout(timer); resolve(msg); });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: myId, method, params })}\n`);
    });
  const init = await request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'proof-303', version: '0' },
  });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  return {
    init: init.result,
    listTools: async () => (await request('tools/list', {})).result.tools,
    call: async (name, args) => (await request('tools/call', { name, arguments: args })).result,
    close: () => child.kill(),
  };
}
