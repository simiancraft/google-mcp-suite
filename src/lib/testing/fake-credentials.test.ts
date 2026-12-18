import { expect, it } from 'bun:test';
import { fakeCredentials } from './fake-credentials.js';

it('fakeCredentials restores the original account and unsets GOOGLE_MCP_DIR', () => {
  const account = process.env['GOOGLE_MCP_ACCOUNT'];
  const dir = process.env['GOOGLE_MCP_DIR'];
  try {
    process.env['GOOGLE_MCP_ACCOUNT'] = 'original';
    delete process.env['GOOGLE_MCP_DIR'];

    const restore = fakeCredentials('test');
    try {
      expect(process.env['GOOGLE_MCP_ACCOUNT']).toBeUndefined();
      expect(process.env['GOOGLE_MCP_DIR']).toBeDefined();
    } finally {
      restore();
    }

    expect(process.env['GOOGLE_MCP_ACCOUNT']).toBe('original');
    expect(process.env['GOOGLE_MCP_DIR']).toBeUndefined();
  } finally {
    if (account === undefined) delete process.env['GOOGLE_MCP_ACCOUNT'];
    else process.env['GOOGLE_MCP_ACCOUNT'] = account;
    if (dir === undefined) delete process.env['GOOGLE_MCP_DIR'];
    else process.env['GOOGLE_MCP_DIR'] = dir;
  }
});
