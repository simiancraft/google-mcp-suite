/**
 * Preload for the mutation runs: refuses every outbound request that does not go to loopback.
 * A mutant can change what the code reaches for, so the mutated suite runs with the network closed.
 * Usage: bun test --preload ./proof/no-network.ts
 */
const real = globalThis.fetch;
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    return Promise.reject(new Error(`no-network preload: refused a request to ${url.host}`));
  }
  return real(input, init);
}) as typeof fetch;
