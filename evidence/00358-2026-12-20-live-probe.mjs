// Live rejection probe: drive the built Chat stdio server bound to one account
// and record what Google answers to download_media and upload_media.
// Usage: node live-probe.mjs <repo-root> <account>
// Nothing is created: the space and media names below do not exist, and the
// one call that needs no name is a read.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, account] = process.argv.slice(2);
const require = createRequire(join(root, 'package.json'));
const load = (spec) => import(pathToFileURL(require.resolve(spec)).href);
const { Client } = await load('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = await load('@modelcontextprotocol/sdk/client/stdio.js');

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(root, 'dist/chat/index.js')],
  env: { ...process.env, GOOGLE_MCP_ACCOUNT: account },
  stderr: 'pipe',
});
let stderr = '';
transport.stderr?.on('data', (chunk) => {
  stderr += chunk;
});
const client = new Client({ name: 'live-probe', version: '0' });
await client.connect(transport);

const show = (label, value) => console.log(`## ${label}\n${JSON.stringify(value, null, 2)}\n`);
show('time', new Date().toISOString());
show('node', process.version);
show('serverInfo', client.getServerVersion());
const { tools } = await client.listTools();
show('tools/list names', tools.map((tool) => tool.name));

// A media resource name in the shape Chat issues them, as far as it can be
// guessed from outside: base64 of a one-field message holding an attachment
// path. The space, message, and attachment in it do not exist.
const inner = Buffer.from('spaces/AAAAAAAAAAA/messages/AAAAAAAAAAA.AAAAAAAAAAA/attachments/AAAAAAAAAAA');
const shaped = Buffer.concat([Buffer.from([0x0a, inner.length]), inner]).toString('base64');

const calls = [
  // A read that needs no name: does Google serve this account's Chat data at all?
  ['search_conversations', { pageSize: 1 }],
  ['download_media', { resourceName: 'spaces/AAAAprobe358/attachments/probe358' }],
  ['download_media', { resourceName: shaped }],
  [
    'upload_media',
    {
      parent: 'spaces/AAAAprobe358',
      filename: 'probe-358.txt',
      mimeType: 'text/plain',
      base64Content: Buffer.from('issue 358 rejection probe').toString('base64'),
    },
  ],
  [
    'upload_media',
    {
      parent: 'spaces/AAAAAAAAAAA',
      filename: 'probe-358.txt',
      mimeType: 'text/plain',
      base64Content: Buffer.from('issue 358 rejection probe').toString('base64'),
    },
  ],
];
for (const [name, args] of calls) {
  show(`tools/call ${name} arguments`, args);
  try {
    const result = await client.callTool({ name, arguments: args });
    if (name === 'search_conversations' && result.isError !== true) {
      // The account's conversations are not evidence; only the fact of an answer is.
      const value = result.structuredContent ?? JSON.parse(result.content[0].text);
      show(`tools/call ${name} result (contents withheld)`, {
        isError: false,
        conversationsReturned: value.conversations.length,
        hasNextPageToken: value.nextPageToken !== undefined,
      });
    } else {
      show(`tools/call ${name} result`, result);
    }
  } catch (error) {
    show(`tools/call ${name} threw`, { message: String(error?.message ?? error) });
  }
}
await client.close();
show('server stderr', stderr);
