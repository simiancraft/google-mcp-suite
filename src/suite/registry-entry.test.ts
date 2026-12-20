import { describe, expect, test } from 'bun:test';
import pkg from '../../package.json' with { type: 'json' };
import entry from '../../server.json' with { type: 'json' };
import { services } from './dispatch.js';
import { stampVersion } from './registry-entry.js';

describe('server.json, the MCP registry entry', () => {
  test('is named by the published package', () => {
    // The registry fetches the published version from npm and rejects the entry
    // unless that version's mcpName equals the entry name.
    expect(entry.name).toBe(pkg.mcpName);
    expect(entry.name).toBe(`io.github.simiancraft/${pkg.name}`);
  });

  test('carries the package version in every version field', () => {
    expect(entry.version).toBe(pkg.version);
    expect(entry.packages.map((each) => each.version)).toEqual([pkg.version]);
  });

  test('launches the front-door bin from npm over stdio', () => {
    const [npm] = entry.packages;
    expect(npm?.registryType).toBe('npm');
    expect(npm?.identifier).toBe(pkg.name);
    expect(npm?.transport).toEqual({ type: 'stdio' });
  });

  test('offers every dispatchable service as the one required positional argument', () => {
    const [npm] = entry.packages;
    expect(npm?.packageArguments).toHaveLength(1);
    const [service] = npm?.packageArguments ?? [];
    expect(service?.type).toBe('positional');
    expect(service?.isRequired).toBe(true);
    expect(service?.choices).toEqual([...services]);
  });

  test('requires the account variable', () => {
    const [npm] = entry.packages;
    expect(npm?.environmentVariables.map(({ name, isRequired }) => ({ name, isRequired }))).toEqual(
      [{ name: 'GOOGLE_MCP_ACCOUNT', isRequired: true }],
    );
  });

  test('keeps the description within the registry limit', () => {
    expect(entry.description.length).toBeLessThanOrEqual(100);
  });
});

describe('stampVersion', () => {
  test('writes the version into every version field and nothing else', () => {
    const before = '{\n  "version": "1.0.0",\n  "packages": [{ "version": "1.0.0" }]\n}\n';
    expect(stampVersion(before, '2.3.4')).toBe(
      '{\n  "version": "2.3.4",\n  "packages": [{ "version": "2.3.4" }]\n}\n',
    );
  });

  test('stamps server.json to a version the entry then carries throughout', async () => {
    const text = await Bun.file(new URL('../../server.json', import.meta.url)).text();
    const stamped = JSON.parse(stampVersion(text, '9.9.9'));
    expect(stamped.version).toBe('9.9.9');
    expect(stamped.packages.map((each: { version: string }) => each.version)).toEqual(['9.9.9']);
    expect(stampVersion(text, pkg.version)).toBe(text);
  });

  test('throws on text with no version field', () => {
    expect(() => stampVersion('{}', '1.0.0')).toThrow(/version/);
  });
});
