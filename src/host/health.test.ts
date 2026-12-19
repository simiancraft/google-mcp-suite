import { describe, expect, it } from 'bun:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isLoopbackPeer, probeHealth } from './health.js';

describe('isLoopbackPeer', () => {
  it('accepts IPv4 loopback, its IPv4-mapped spelling, and ::1', () => {
    for (const address of ['127.0.0.1', '127.0.0.53', '::ffff:127.0.0.1', '::1']) {
      expect(isLoopbackPeer(address)).toBe(true);
    }
  });

  it('refuses every other address, and a missing one', () => {
    for (const address of ['172.17.0.1', '::ffff:10.0.0.2', '192.168.1.127', 'fe80::1', '']) {
      expect(isLoopbackPeer(address)).toBe(false);
    }
    expect(isLoopbackPeer(undefined)).toBe(false);
  });
});

async function serve(status: number): Promise<{ port: number; close: () => void }> {
  const server = createServer((_req, res) => {
    res.writeHead(status);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as AddressInfo).port, close: () => server.close() };
}

describe('probeHealth', () => {
  it('is true only for a 204', async () => {
    const ok = await serve(204);
    const wrong = await serve(200);
    try {
      expect(await probeHealth(ok.port)).toBe(true);
      expect(await probeHealth(wrong.port)).toBe(false);
    } finally {
      ok.close();
      wrong.close();
    }
  });

  it('is false when nothing listens or nothing answers in time', async () => {
    const gone = await serve(204);
    gone.close();
    expect(await probeHealth(gone.port)).toBe(false);
    const silent = createServer(() => {});
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    try {
      expect(await probeHealth((silent.address() as AddressInfo).port, 50)).toBe(false);
    } finally {
      silent.closeAllConnections();
      silent.close();
    }
  });
});
