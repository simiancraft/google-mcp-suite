import { describe, expect, it } from 'bun:test';
import { mergeOperations } from '../lib/operation.js';
import { fakeCredentials } from '../lib/testing/fake-credentials.js';
import { methods } from './methods/registry.js';
import { service } from './service.js';
import { tools } from './tools/registry.js';

describe('sheets service definition', () => {
  it('names the service and carries its merged operations and instructions', () => {
    expect(service.name).toBe('sheets');
    expect(Object.keys(service.operations)).toEqual([
      ...Object.keys(tools),
      ...Object.keys(methods),
    ]);
    expect(service.instructions).toBeTruthy();
    expect(service.runAuth).toBeDefined();
    expect(service.staleCredentials).toBeDefined();
  });

  it('rejects a tool that collides with a method', () => {
    const collision = { get_values: methods.get_values };
    expect(() => mergeOperations(collision, methods)).toThrow(
      'Duplicate operation name: get_values',
    );
  });

  it('builds the Sheets client for an account from its stored token', async () => {
    const restore = fakeCredentials('someone');
    try {
      const client = await service.client('someone');
      expect(client.spreadsheets).toBeDefined();
    } finally {
      restore();
    }
  });
});
