/**
 * Replay probe for create_conversation: what the suite's server does when the
 * stored credentials go stale part-way through the call. No network, no credential.
 * Run from the repository root: bun run proof/replay-probe.ts
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ChatClient } from '../src/chat/operation.js';
import { service } from '../src/chat/service.js';
import { createServer } from '../src/lib/server.js';

const stale = () =>
  Object.assign(new Error('invalid_grant'), { response: { data: { error: 'invalid_grant' } } });

async function run(title: string, failAt: 'account' | 'setup' | 'patch') {
  const calls: string[] = [];
  let builds = 0;
  const build = (healed: boolean) => {
    const which = healed ? 'healed' : 'stale';
    return {
      account: async () => {
        calls.push(`${which} client: account`);
        if (!healed && failAt === 'account') throw stale();
        return { email: 'me@example.org', consumer: false };
      },
      spaces: {
        setup: async () => {
          calls.push(`${which} client: spaces.setup`);
          if (!healed && failAt === 'setup') throw stale();
          return { data: { name: 'spaces/AAA', spaceType: 'SPACE', displayName: 'Launch' } };
        },
        patch: async () => {
          calls.push(`${which} client: spaces.patch`);
          if (!healed && failAt === 'patch') throw stale();
          return { data: {} };
        },
      },
    } as unknown as ChatClient;
  };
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
const a = await run('credentials go stale on the account read, before any Chat request', 'account');
const b = await run('credentials go stale on spaces.setup', 'setup');
const c = await run('credentials go stale on spaces.patch, after spaces.setup succeeded', 'patch');
// The property under proof: nothing runs twice, and the rebuilt client is never called.
const ok =
  a.calls.join() === 'stale client: account' && a.isError && a.builds === 2 &&
  b.calls.join() === 'stale client: account,stale client: spaces.setup' && b.isError && b.builds === 2 &&
  c.calls.join() === 'stale client: account,stale client: spaces.setup,stale client: spaces.patch' && c.isError;
console.log(`\n# ${ok ? 'NOT REPLAYED in any case: the account was read once, spaces.setup ran at most once, and the rebuilt client was never called' : 'UNEXPECTED'}`);
console.log(`# client builds: ${a.builds} when the account read raised invalid_grant and ${b.builds} when setup raised it (the server reloaded the client and handed the retry back);`);
console.log(`#                ${c.builds} when the patch raised it (the handler wraps that error, so the server does not see it as stale and does not reload)`);
process.exit(ok ? 0 : 1);
