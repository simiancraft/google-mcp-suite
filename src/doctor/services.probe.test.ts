import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OAuth2Client } from 'google-auth-library';

// Mock the Google clients so each probe exercises its code path without a
// network call. The response holders are read at call time, so each test can
// vary the response. Note: mock.module patches the module registry
// process-wide for the test run, so a future test file that value-imports
// @googleapis/{gmail,calendar,sheets,docs,drive} may receive these mocks depending on
// file order; keep value-level imports of those modules out of other tests.
let profile: { emailAddress?: string } = {};
mock.module('@googleapis/gmail', () => ({
  gmail: () => ({ users: { getProfile: async () => ({ data: profile }) } }),
}));

let primaryCalendar: { summary?: string; timeZone?: string } = {};
mock.module('@googleapis/calendar', () => ({
  calendar: () => ({ calendars: { get: async () => ({ data: primaryCalendar }) } }),
}));

let docsProbeResult: { data?: unknown; error?: unknown } = {};
mock.module('@googleapis/docs', () => ({
  docs: () => ({
    documents: {
      get: async () => {
        if (docsProbeResult.error) throw docsProbeResult.error;
        return { data: docsProbeResult.data ?? {} };
      },
    },
  }),
}));

let aboutUser: { emailAddress?: string } = {};
mock.module('@googleapis/drive', () => ({
  drive: () => ({ comments: {}, about: { get: async () => ({ data: { user: aboutUser } }) } }),
}));

let sampleSpreadsheet: { properties?: { title?: string } } = {};
let spreadsheetIdAsked: string | undefined;
mock.module('@googleapis/sheets', () => ({
  sheets: () => ({
    spreadsheets: {
      get: async (params: { spreadsheetId: string }) => {
        spreadsheetIdAsked = params.spreadsheetId;
        return { data: sampleSpreadsheet };
      },
    },
  }),
}));

const ENV = [
  'GOOGLE_MCP_DIR',
  'GOOGLE_MCP_TOKEN',
  'GOOGLE_MCP_CLIENT_SECRET',
  'GOOGLE_MCP_ACCOUNT',
] as const;
const saved: Record<string, string | undefined> = {};
let dir: string;

beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  dir = mkdtempSync(path.join(os.tmpdir(), 'doctor-probe-'));
  for (const k of ENV) delete process.env[k];
  process.env['GOOGLE_MCP_DIR'] = dir;
  writeFileSync(
    path.join(dir, 'client_secret.json'),
    JSON.stringify({ installed: { client_id: 'id', client_secret: 'secret' } }),
  );
  const tokens = path.join(dir, 'tokens');
  mkdirSync(tokens, { recursive: true });
  writeFileSync(
    path.join(tokens, 'acct.json'),
    JSON.stringify({ access_token: 'a', refresh_token: 'r' }),
  );
});

afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(dir, { recursive: true, force: true });
});

async function runProbe(service: string, account: string): Promise<string | undefined> {
  const { SERVICES } = await import('./services.js');
  const found = SERVICES.find((s) => s.name === service);
  return found?.probe?.(account);
}

describe('gmail probe', () => {
  it('returns the profile email address', async () => {
    profile = { emailAddress: 'info@example.com' };
    expect(await runProbe('gmail', 'acct')).toBe('info@example.com');
  });

  it('falls back to a reachable marker when no email is returned', async () => {
    profile = {};
    expect(await runProbe('gmail', 'acct')).toBe('(reachable)');
  });
});

describe('sheets probe', () => {
  it('returns the public sample spreadsheet title', async () => {
    sampleSpreadsheet = { properties: { title: 'Example Spreadsheet' } };
    expect(await runProbe('sheets', 'acct')).toBe('Example Spreadsheet');
    expect(spreadsheetIdAsked).toBe('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms');
  });

  it('falls back to a reachable marker when the title is absent', async () => {
    sampleSpreadsheet = {};
    expect(await runProbe('sheets', 'acct')).toBe('(reachable)');
  });
});

describe('drive probe', () => {
  it("returns the authenticated user's email address", async () => {
    aboutUser = { emailAddress: 'info@example.com' };
    expect(await runProbe('drive', 'acct')).toBe('info@example.com');
  });

  it('falls back to a reachable marker when no email is returned', async () => {
    aboutUser = {};
    expect(await runProbe('drive', 'acct')).toBe('(reachable)');
  });
});

describe('docs probe', () => {
  it('treats a clean 404 on the sentinel as reachable', async () => {
    docsProbeResult = { error: { status: 404 } };
    expect(await runProbe('docs', 'acct')).toBe('(reachable)');
    docsProbeResult = { error: { response: { status: 404 } } };
    expect(await runProbe('docs', 'acct')).toBe('(reachable)');
  });

  it('reports reachable if the sentinel somehow resolves', async () => {
    docsProbeResult = { data: { documentId: 'x' } };
    expect(await runProbe('docs', 'acct')).toBe('(reachable)');
  });

  it('rethrows non-404 failures (auth, disabled API)', async () => {
    docsProbeResult = { error: { status: 403, message: 'disabled' } };
    await expect(runProbe('docs', 'acct')).rejects.toMatchObject({ status: 403 });
    docsProbeResult = { error: 'string error' };
    await expect(runProbe('docs', 'acct')).rejects.toBe('string error');
  });
});

// The Picker API has no `@googleapis/*` client module to mock, so these tests
// run the account's real OAuth client and answer its transport: the probe sees
// the errors the library really throws for each response.
describe('photos probe', () => {
  const SENTINEL =
    'https://photospicker.googleapis.com/v1/sessions/google-mcp-doctor-probe-sentinel';
  type Options = Parameters<OAuth2Client['request']>[0];
  // Typed to the promise overload: the library also declares a callback form.
  const send: (this: OAuth2Client, options: Options) => Promise<unknown> =
    OAuth2Client.prototype.request;
  type Asked = { method: string | undefined; url: string; authorization: string | null };
  let request: { mockRestore: () => void } | undefined;

  function googleError(code: number, status: string): Response {
    return Response.json({ error: { code, message: status, status } }, { status: code });
  }

  function answer(respond: () => Response): Asked[] {
    const asked: Asked[] = [];
    request = spyOn(OAuth2Client.prototype, 'request').mockImplementation(function (
      this: OAuth2Client,
      options: Options,
    ) {
      return send.call(this, {
        ...options,
        fetchImplementation: async (url, init) => {
          asked.push({
            method: init?.method,
            url: String(url),
            authorization: new Headers(init?.headers).get('authorization'),
          });
          return respond();
        },
      });
    } as never);
    return asked;
  }

  beforeEach(() => {
    // An unexpired token, as a stored one is: without an expiry the library
    // answers a 401 or 403 by refreshing the token over the network.
    writeFileSync(
      path.join(dir, 'tokens', 'acct.json'),
      JSON.stringify({ access_token: 'a', refresh_token: 'r', expiry_date: Date.now() + 3600_000 }),
    );
  });

  afterEach(() => {
    request?.mockRestore();
    request = undefined;
  });

  it("treats Google's NOT_FOUND on the sentinel session as reachable", async () => {
    const asked = answer(() => googleError(404, 'NOT_FOUND'));
    expect(await runProbe('photos', 'acct')).toBe('(reachable)');
    expect(asked).toEqual([{ method: 'GET', url: SENTINEL, authorization: 'Bearer a' }]);
  });

  it('reports reachable if the sentinel somehow resolves', async () => {
    answer(() => Response.json({ id: 'google-mcp-doctor-probe-sentinel' }));
    expect(await runProbe('photos', 'acct')).toBe('(reachable)');
  });

  it('rethrows a 404 that is not the Google NOT_FOUND body', async () => {
    const pages = [
      () => new Response('<html>', { status: 404, headers: { 'content-type': 'text/html' } }),
      () => Response.json(null, { status: 404 }),
      () => Response.json({ error: 'not_found' }, { status: 404 }),
      () => googleError(404, 'UNIMPLEMENTED'),
    ];
    for (const page of pages) {
      answer(page);
      await expect(runProbe('photos', 'acct')).rejects.toMatchObject({ status: 404 });
      request?.mockRestore();
    }
  });

  it('rethrows every other Google error status after one request', async () => {
    const failures = [
      [401, 'UNAUTHENTICATED'],
      [403, 'PERMISSION_DENIED'],
      [429, 'RESOURCE_EXHAUSTED'],
      // The sentinel is the pair: NOT_FOUND under any other HTTP status fails.
      [400, 'NOT_FOUND'],
    ] as const;
    for (const [code, status] of failures) {
      const asked = answer(() => googleError(code, status));
      await expect(runProbe('photos', 'acct')).rejects.toMatchObject({ status: code });
      expect(asked).toHaveLength(1);
      request?.mockRestore();
    }
  });

  it('rethrows transport failures', async () => {
    answer(() => {
      throw new TypeError('fetch failed');
    });
    await expect(runProbe('photos', 'acct')).rejects.toThrow('fetch failed');
    request?.mockRestore();
    request = spyOn(OAuth2Client.prototype, 'request').mockRejectedValue('string error' as never);
    await expect(runProbe('photos', 'acct')).rejects.toBe('string error');
  });
});

describe('calendar probe', () => {
  it('returns the primary calendar summary', async () => {
    primaryCalendar = { summary: 'info@example.com', timeZone: 'America/Chicago' };
    expect(await runProbe('calendar', 'acct')).toBe('info@example.com');
  });

  it('falls back to the time zone when there is no summary', async () => {
    primaryCalendar = { timeZone: 'America/Chicago' };
    expect(await runProbe('calendar', 'acct')).toBe('America/Chicago');
  });

  it('falls back to a reachable marker when the calendar is bare', async () => {
    primaryCalendar = {};
    expect(await runProbe('calendar', 'acct')).toBe('(reachable)');
  });
});
