/**
 * The host's liveness route: `GET /healthz` answers 204 to a loopback peer,
 * with no token and no accounts, so a supervisor or a container HEALTHCHECK
 * on the same machine can probe it. Any other peer gets the answer any
 * unknown path gets.
 */
export const HEALTH_PATH = '/healthz';

/** True for a loopback peer address, including the IPv4-mapped IPv6 spelling. */
export function isLoopbackPeer(address: string | undefined): boolean {
  return address === '::1' || /^(::ffff:)?127\./.test(address ?? '');
}

/**
 * `google-mcp-host --healthcheck`: probe the health route on this machine's
 * loopback address at `port`; true on 204. A host bound to one non-loopback
 * address is not reachable here, and fails the probe.
 */
export async function probeHealth(port: number, timeoutMs = 3000): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}${HEALTH_PATH}`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.status === 204;
  } catch {
    return false;
  }
}
