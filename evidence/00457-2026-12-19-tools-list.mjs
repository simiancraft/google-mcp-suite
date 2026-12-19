// usage: node 00457-2026-12-19-tools-list.mjs <checkout-dir> <out.json>
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { connect } from './00457-2026-12-19-mcp-stdio.mjs';

const [dir, out] = process.argv.slice(2);
const commit = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD']).toString().trim();
const server = await connect(`${dir}/dist/gmail/index.js`, 'agents');
const tools = await server.listTools();
const { serverInfo, protocolVersion, instructions } = server.init;
server.close();
writeFileSync(out, `${JSON.stringify({ commit, bin: 'dist/gmail/index.js', protocolVersion, serverInfo, instructions, toolCount: tools.length, tools }, null, 2)}\n`);
console.log(commit, tools.length);
