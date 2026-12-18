import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clientSummary, loadClientSecret } from './client.js';

const ENV = ['GOOGLE_MCP_DIR', 'GOOGLE_MCP_CLIENT_SECRET'] as const;
const saved: Record<string, string | undefined> = {};
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'auth-client-'));
  for (const key of ENV) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  process.env['GOOGLE_MCP_DIR'] = dir;
});

afterEach(() => {
  for (const key of ENV) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  rmSync(dir, { recursive: true, force: true });
});

const write = (value: unknown) =>
  writeFileSync(path.join(dir, 'client_secret.json'), JSON.stringify(value));

describe('clientSummary', () => {
  it('is undefined when no client secret file exists', () => {
    expect(clientSummary()).toBeUndefined();
  });

  it('names the kind, id, and project, never the secret', () => {
    write({ web: { client_id: 'id-1', client_secret: 'shh', project_id: 'proj' } });
    const summary = clientSummary();
    expect(summary).toEqual({ kind: 'web', clientId: 'id-1', projectId: 'proj' });
    expect(JSON.stringify(summary)).not.toContain('shh');
    write({ installed: { client_id: 'id-2', client_secret: 'shh' } });
    expect(clientSummary()).toEqual({ kind: 'installed', clientId: 'id-2' });
  });

  it('throws for an invalid file, as loadClientSecret does', () => {
    write({ installed: { client_id: 'id-only' } });
    expect(() => clientSummary()).toThrow(/Invalid OAuth client secret/);
    expect(() => loadClientSecret()).toThrow(/Invalid OAuth client secret/);
  });
});
