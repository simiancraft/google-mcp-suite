import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

/** One request as it reached the stub: method, path with query, headers, body. */
export type StubRequest = {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
};

/** The stub's answer: a status and a JSON body. */
type StubResponse = { status: number; body: unknown };

type StubServer = {
  /** Every request received, in arrival order. */
  requests: StubRequest[];
  /**
   * A gaxios `fetchImplementation` that sends every request to the stub,
   * whatever host its URL names (keeping the path and query), so a real
   * `@googleapis/*` client built with it never leaves the loopback interface.
   */
  fetchImplementation: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>;
  close: () => Promise<void>;
};

/**
 * A loopback HTTP server standing in for a Google API, so a test can drive a
 * real client (its request serialization, auth headers, and retry policy)
 * end to end and assert on the bytes that arrive. `respond` answers each
 * request after its body is read; it sees the requests received so far,
 * including the current one, so it can answer a retry differently from the
 * first attempt.
 */
export async function stubServer(
  respond: (request: StubRequest, requests: StubRequest[]) => StubResponse,
): Promise<StubServer> {
  const requests: StubRequest[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const request: StubRequest = {
        method: req.method ?? '',
        path: req.url ?? '',
        headers: req.headers,
        body: Buffer.concat(chunks),
      };
      requests.push(request);
      const { status, body } = respond(request, requests);
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    requests,
    fetchImplementation: (input, init) => {
      // gaxios passes the request URL as a URL object.
      const url = new URL(String(input));
      return fetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, init);
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
