// Remove Drive fixtures a live pass for issue 425 made and could not remove itself, then confirm.
// Usage: node live-cleanup.mjs <checkout with dist built from the head> <fileId>...
// Deletes only the IDs given, which must be titled issue-425*; reads each back as not found.
import os from 'node:os';
import path from 'node:path';

const [worktree, ...ids] = process.argv.slice(2);
const sdk = path.join(worktree, 'node_modules/@modelcontextprotocol/sdk/dist/esm');
const { Client } = await import(path.join(sdk, 'client/index.js'));
const { StdioClientTransport } = await import(path.join(sdk, 'client/stdio.js'));
const redact = (text) =>
  text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/0A[\w-]{11}Uk9PVA/g, '<my-drive-root>')
    .replaceAll(os.homedir(), '~');
const say = (...lines) => console.log(redact(lines.join('\n')));
const failures = [];
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};
const client = new Client({ name: 'issue-425-cleanup', version: '0' });
await client.connect(
  new StdioClientTransport({
    command: 'node',
    args: [path.join(worktree, 'dist/drive/index.js')],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GOOGLE_MCP_ACCOUNT: 'agents' },
    stderr: 'inherit',
  }),
);
async function call(name, args) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content ?? []).map((c) => c.text ?? '').join('\n');
  const ok = result.isError !== true;
  const brief = ok && name === 'get_file_metadata' ? JSON.stringify({ id: result.structuredContent.id, title: result.structuredContent.title, mimeType: result.structuredContent.mimeType, fileSize: result.structuredContent.fileSize }) : ok ? JSON.stringify(result.structuredContent) : text;
  say(`> ${name} ${JSON.stringify(args)}`, `< ${ok ? 'ok' : 'isError'}: ${brief}`);
  return { ok, data: result.structuredContent, text };
}
say(`# cleanup of an interrupted issue 425 live pass, ${new Date().toISOString()}`);
say('account: the dedicated agent test account (label "agents")');
for (const fileId of ids) {
  const meta = await call('get_file_metadata', { fileId });
  if (!meta.ok) {
    check(`${fileId} is already gone`, /not found/i.test(meta.text));
    continue;
  }
  if (!String(meta.data?.title).startsWith('issue-425')) {
    check(`${fileId} is a fixture of this issue's pass (title starts with issue-425); not deleted`, false, meta.data?.title);
    continue;
  }
  check(`delete_file ${fileId} (${meta.data.title})`, (await call('delete_file', { fileId })).ok);
}
for (const fileId of ids) {
  const gone = await call('get_file_metadata', { fileId });
  check(`${fileId} is not found`, !gone.ok && /not found/i.test(gone.text));
}
for (const query of ["title contains 'issue-425'", "title contains 'issue-425' and trashed = true"]) {
  const found = await call('search_files', { query });
  check(`no file matches ${query}`, (found.data?.files ?? []).length === 0, `${(found.data?.files ?? []).length} found`);
}
await client.close();
say('', `## ${failures.length === 0 ? 'verdict PASS' : `verdict FAIL: ${failures.length} check(s) failed`}`);
process.exit(failures.length === 0 ? 0 : 1);
