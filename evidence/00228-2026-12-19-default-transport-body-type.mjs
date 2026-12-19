// What does an OAuth2Client built the way src/auth/client.ts builds it
// (no fetchImplementation) hand back for responseType 'stream'?
// usage: <node|bun> default-transport.mjs <worktree> <port>   (needs a listener on <port>)
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [root, port] = process.argv.slice(2);
const { OAuth2Client } = await import(pathToFileURL(join(root, 'node_modules/google-auth-library/build/src/index.js')).href);
const client = new OAuth2Client('fake-id', 'fake-secret', undefined);
client.setCredentials({ access_token: 'fake-access' });
const res = await client.request({
  url: `http://127.0.0.1:${port}/p/expired=d`,
  responseType: 'stream',
  redirect: 'manual',
  validateStatus: () => true,
});
console.log(JSON.stringify({
  runtime: typeof Bun === 'undefined' ? `node ${process.version}` : `bun ${Bun.version}`,
  status: res.status,
  bodyType: res.data?.constructor?.name,
  'typeof body.cancel': typeof res.data?.cancel,
  'typeof body.destroy': typeof res.data?.destroy,
  'typeof body[Symbol.asyncIterator]': typeof res.data?.[Symbol.asyncIterator],
}));
res.data?.destroy?.();
await res.data?.cancel?.();
