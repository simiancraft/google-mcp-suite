// Launch one registry-shaped command (npx -y --package=<tarball> google-mcp-suite <service>) over stdio and
// speak MCP to it: initialize, then tools/list. Prints what the server answered.
import { spawn } from 'node:child_process';

const [pkg, service] = process.argv.slice(2);
const child = spawn('npx', ['-y', `--package=${pkg}`, 'google-mcp-suite', service], { stdio: ['pipe', 'pipe', 'pipe'] });
let buffer = '';
let stderr = '';
const waiting = new Map();
child.stderr.on('data', (chunk) => { stderr += chunk; });
child.stdout.on('data', (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf('\n');
  while (newline !== -1) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (line) {
      const message = JSON.parse(line);
      waiting.get(message.id)?.(message);
    }
    newline = buffer.indexOf('\n');
  }
});
const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
const request = (id, method, params) =>
  new Promise((resolve, reject) => {
    waiting.set(id, resolve);
    setTimeout(() => reject(new Error(`timeout on ${method}; stderr: ${stderr}`)), 90_000);
    send({ jsonrpc: '2.0', id, method, params });
  });

try {
  const init = await request(1, 'initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'proof', version: '0' },
  });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const list = await request(2, 'tools/list', {});
  const { serverInfo, protocolVersion } = init.result;
  const tools = list.result.tools;
  console.log(
    `${service}: serverInfo=${JSON.stringify(serverInfo)} protocol=${protocolVersion} tools=${tools.length} first=${tools[0]?.name}`,
  );
  child.kill();
  process.exit(0);
} catch (error) {
  console.log(`${service}: FAILED ${error.message}`);
  child.kill();
  process.exit(1);
}
