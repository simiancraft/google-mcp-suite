import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Mock the Google clients so each probe exercises its code path without a
// network call. The response holders are read at call time, so each test can
// vary the response. Note: mock.module patches the module registry
// process-wide for the test run, so a future test file that value-imports
// @googleapis/{gmail,calendar,sheets,docs,drive,slides} may receive these mocks depending on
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

let slidesProbeResult: { data?: { title?: string }; error?: unknown } = {};
let presentationAsked: { presentationId: string; fields?: string } | undefined;
mock.module('@googleapis/slides', () => ({
  slides: () => ({
    presentations: {
      pages: {},
      get: async (params: { presentationId: string; fields?: string }) => {
        presentationAsked = params;
        if (slidesProbeResult.error) throw slidesProbeResult.error;
        return { data: slidesProbeResult.data ?? {} };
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

describe('slides probe', () => {
  it('returns the public sample presentation title, asking for the title alone', async () => {
    slidesProbeResult = { data: { title: 'Baby album' } };
    expect(await runProbe('slides', 'acct')).toBe('Baby album');
    expect(presentationAsked).toEqual({
      presentationId: '1EAYk18WDjIG-zp_0vLm3CsfQh_i8eXc67Jo2O9C6Vuc',
      fields: 'title',
    });
  });

  it('falls back to a reachable marker when the title is absent', async () => {
    slidesProbeResult = {};
    expect(await runProbe('slides', 'acct')).toBe('(reachable)');
  });

  it('rethrows a rejected token (401) and a disabled API or missing scope (403)', async () => {
    slidesProbeResult = { error: { status: 401, message: 'Invalid Credentials' } };
    await expect(runProbe('slides', 'acct')).rejects.toMatchObject({ status: 401 });
    slidesProbeResult = { error: { status: 403, message: 'disabled' } };
    await expect(runProbe('slides', 'acct')).rejects.toMatchObject({ status: 403 });
  });

  it('rethrows a 404: an unpublished sample is a failure, not proof of reach', async () => {
    slidesProbeResult = { error: { status: 404, message: 'Requested entity was not found.' } };
    await expect(runProbe('slides', 'acct')).rejects.toMatchObject({ status: 404 });
    slidesProbeResult = { error: { response: { status: 404 } } };
    await expect(runProbe('slides', 'acct')).rejects.toMatchObject({ response: { status: 404 } });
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
