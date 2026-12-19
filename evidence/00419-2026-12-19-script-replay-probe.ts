/**
 * Replay probe for create_conversation: what the suite's server does when the
 * stored credentials go stale part-way through the call. No network, no credential.
 * Run from the repository root: bun run proof/replay-probe.ts
 */
import type { chat_v1 } from '@googleapis/chat';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { service } from '../src/chat/service.js';
import { createServer } from '../src/lib/server.js';

const stale = () =>
  Object.assign(new Error('invalid_grant'), { response: { data: { error: 'invalid_grant' } } });

async function run(title: string, failAt: 'setup' | 'patch') {
  const calls: string[] = [];
  let builds = 0;
  const build = (healed: boolean) =>
    ({
      spaces: {
        setup: async () => {
          calls.push(`${healed ? 'healed' : 'stale'} client: spaces.setup`);
          if (!healed && failAt === 'setup') throw stale();
          return { data: { name: 'spaces/AAA', spaceType: 'SPACE', displayName: 'Launch' } };
        },
        patch: async () => {
          calls.push(`${healed ? 'healed' : 'stale'} client: spaces.patch`);
          if (!healed && failAt === 'patch') throw stale();
          return { data: {} };
        },
      },
    }) as unknown as chat_v1.Chat;
  const mcp = await createServer(
    {
      ...service,
      client: async () => {
        builds += 1;
        return build(builds > 1);
      },
    },
    'proof-account',
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await mcp.connect(serverSide);
  const client = new Client({ name: 'replay-probe', version: '0' });
  await client.connect(clientSide);
  const result = await client.callTool({
    name: 'create_conversation',
    arguments: { displayName: 'Launch', historyOn: true },
  });
  console.log(`## ${title}`);
  for (const call of calls) console.log(`  ${call}`);
  console.log(`  client builds: ${builds}`);
  console.log(`  isError: ${result.isError === true}`);
  console.log(`  text: ${(result.content as { text: string }[])[0]?.text}`);
  await client.close();
  await mcp.close();
  return { calls, builds, isError: result.isError === true };
}

const head = Bun.spawnSync(['git', 'rev-parse', 'HEAD']).stdout.toString().trim();
console.log(`# head: ${head}\n`);
const a = await run('credentials go stale on spaces.setup', 'setup');
const b = await run('credentials go stale on spaces.patch, after spaces.setup succeeded', 'patch');
// The property under proof: spaces.setup runs once in total, and the rebuilt client is never called.
const ok =
  a.calls.join() === 'stale client: spaces.setup' && a.isError &&
  b.calls.join() === 'stale client: spaces.setup,stale client: spaces.patch' && b.isError;
console.log(`\n# ${ok ? 'NOT REPLAYED in either case: spaces.setup ran once and the rebuilt client was never called' : 'UNEXPECTED'}`);
console.log(`# client builds: ${a.builds} when setup raised invalid_grant (the server reloaded the client and handed the retry back);`);
console.log(`#                ${b.builds} when the patch raised it (the handler wraps that error, so the server does not see it as stale and does not reload)`);
process.exit(ok ? 0 : 1);
