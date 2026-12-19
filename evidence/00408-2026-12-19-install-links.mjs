// Pull every install link out of README.md, decode what each one registers, and ask
// each endpoint how it answers (no redirect is followed).
import { readFileSync } from 'node:fs';

const readme = readFileSync(process.argv[2], 'utf8');
const links = [...readme.matchAll(/\((https:\/\/(?:vscode\.dev\/redirect\/mcp\/install|cursor\.com\/install-mcp)\?[^)]+)\)/g)].map((m) => m[1]);
console.log(`${links.length} install links in README.md`);
for (const link of links) {
  const url = new URL(link);
  const name = url.searchParams.get('name');
  const raw = url.searchParams.get('config');
  const vscode = url.hostname === 'vscode.dev';
  const config = JSON.parse(vscode ? raw : atob(raw));
  const inputs = url.searchParams.get('inputs');
  const response = await fetch(link, { redirect: 'manual' });
  const location = response.headers.get('location');
  console.log(`\n${vscode ? 'VS Code' : 'Cursor'}  name=${name}`);
  console.log(`  registers: ${config.command} ${config.args.join(' ')}   env=${JSON.stringify(config.env)}`);
  if (inputs) console.log(`  inputs:    ${inputs}`);
  console.log(`  answers:   HTTP ${response.status}${location ? ` -> ${decodeURIComponent(location)}` : ''}`);
}
