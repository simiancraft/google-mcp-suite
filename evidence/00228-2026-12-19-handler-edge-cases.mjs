// Characterizes three corners of the BUILT download_media_item handler (dist/)
// that its test file does not pin: the two mutants that survive the mutation
// check, and the transport-failure scrub after a redirect to the host root.
// Fake fetches only; nothing here opens a socket.
//
// usage: node edge-cases.mjs <checkout with node_modules and dist built>
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
const at = (p) => pathToFileURL(join(root, p)).href;
const { handler } = await import(at('dist/photos/methods/download_media_item/handler.js'));
const { schema } = await import(at('dist/photos/methods/download_media_item/schema.js'));
const { OAuth2Client } = await import(at('node_modules/google-auth-library/build/src/index.js'));
const nodeFetch = (await import(at('node_modules/node-fetch/src/index.js'))).default;

const item = { id: 'plate-1', type: 'PHOTO', mediaFile: { baseUrl: 'https://lh3.googleusercontent.com/p/fixture' } };
async function run(respond) {
  const calls = [];
  const client = new OAuth2Client({
    transporterOptions: {
      fetchImplementation: async (url, init) => {
        calls.push(`${init?.method} ${url} [${new Headers(init?.headers).get('authorization')}]`);
        return respond(String(url), calls.length);
      },
    },
  });
  client.setCredentials({ access_token: 'fake-access' });
  try {
    const result = await handler(client, schema.input.parse({ mediaItem: item }));
    return { result, calls };
  } catch (error) {
    return { error: `${error.constructor.name}: ${error.message}`, calls };
  }
}
const redirect = (location) => new Response(null, { status: 302, headers: { location } });
const report = { node: process.version };

// Survivor "password check alone removed": a redirect whose userinfo is a
// password with no username. The shipped handler refuses it after one request.
report.passwordOnlyUserinfoRedirect = {
  shippedHandler: await run(() => redirect('https://:secret@lh3.googleusercontent.com/p/moved')),
  // What the transports do with such a URL if a handler ever requested it.
  transports: {},
};
for (const [name, f] of [['node-fetch', nodeFetch], ['global fetch', globalThis.fetch]]) {
  try {
    await f('https://:secret@lh3.googleusercontent.com/p/moved', { redirect: 'manual' });
    report.passwordOnlyUserinfoRedirect.transports[name] = 'sent a request';
  } catch (error) {
    report.passwordOnlyUserinfoRedirect.transports[name] = `threw before any request: ${error.constructor.name}`;
  }
}

// Survivor "a 200 with no body is not treated as empty": only a web fetch can
// yield a null body; node-fetch always yields a stream.
report.bodilessOk = await run(() => new Response(null, { status: 200 }));

// The scrub removes the failing hop's path wherever it occurs in the message.
// After a redirect to the host root that path is "/".
report.transportFailureAfterRedirectToRoot = await run((url, count) => {
  if (count === 1) return redirect('/');
  throw new Error(`request to ${url} failed, reason: connect ECONNREFUSED 192.0.2.1:443`);
});

console.log(JSON.stringify(report, null, 2));
