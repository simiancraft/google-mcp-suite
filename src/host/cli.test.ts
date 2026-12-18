import { describe, expect, it } from 'bun:test';
import { DEFAULT_IDLE_MINUTES, DEFAULT_PORT, parse, usage } from './cli.js';

describe('parse', () => {
  it('defaults to loopback, the default port, and the roster', () => {
    expect(parse([], {})).toEqual({
      port: DEFAULT_PORT,
      hostname: '127.0.0.1',
      idleMs: DEFAULT_IDLE_MINUTES * 60_000,
      token: undefined,
      accounts: undefined,
      allowOrigins: [],
    });
  });

  it('reads every flag, with --account repeatable', () => {
    expect(
      parse(
        [
          '--port',
          '9000',
          '--host',
          '0.0.0.0',
          '--idle',
          '30',
          '--token',
          's3',
          '--account',
          'a',
          '--account',
          'b',
          '--allow-origin',
          'https://app.example',
          '--allow-origin',
          'http://10.0.0.5:3000',
        ],
        {},
      ),
    ).toEqual({
      port: 9000,
      hostname: '0.0.0.0',
      idleMs: 30 * 60_000,
      token: 's3',
      accounts: ['a', 'b'],
      allowOrigins: ['https://app.example', 'http://10.0.0.5:3000'],
    });
  });

  it('takes the token from the environment when the flag is absent', () => {
    const cli = parse([], { GOOGLE_MCP_HOST_TOKEN: 'from-env' });
    expect('token' in cli && cli.token).toBe('from-env');
  });

  it('prefers the flag over the environment', () => {
    const cli = parse(['--token', 'flag'], { GOOGLE_MCP_HOST_TOKEN: 'from-env' });
    expect('token' in cli && cli.token).toBe('flag');
  });

  it('refuses an empty or blank bearer token from the flag or the environment', () => {
    expect(() => parse(['--token', ''], {})).toThrow('the bearer token is empty');
    expect(() => parse([], { GOOGLE_MCP_HOST_TOKEN: '   ' })).toThrow('the bearer token is empty');
  });

  it('refuses GOOGLE_MCP_TOKEN, which would serve every account from one token file', () => {
    expect(() => parse([], { GOOGLE_MCP_TOKEN: '/tmp/one.json' })).toThrow(
      /GOOGLE_MCP_TOKEN is set/,
    );
    expect(parse([], { GOOGLE_MCP_TOKEN: ' ' })).toMatchObject({ token: undefined });
  });

  it('refuses an --allow-origin that is not exactly an http or https origin', () => {
    for (const bad of [
      'app.example',
      'https://app.example/',
      'https://app.example/path',
      'ftp://x.example',
      'null',
    ]) {
      expect(() => parse(['--allow-origin', bad], {})).toThrow(
        /--allow-origin must be an http or https origin/,
      );
    }
  });

  it('reads only the port for --healthcheck, ignoring configuration the host would refuse', () => {
    expect(parse(['--healthcheck'], { GOOGLE_MCP_TOKEN: '/tmp/x.json' })).toEqual({
      healthcheck: { port: DEFAULT_PORT },
    });
    expect(parse(['--healthcheck', '--port', '9000'], {})).toEqual({
      healthcheck: { port: 9000 },
    });
  });

  it('returns the usage text on --help and -h', () => {
    expect(parse(['--help'], {})).toEqual({ help: usage });
    expect(parse(['-h'], {})).toEqual({ help: usage });
  });

  it('rejects a non-integer or negative port and idle', () => {
    expect(() => parse(['--port', 'abc'], {})).toThrow(/--port must be a non-negative integer/);
    expect(() => parse(['--port', '-1'], {})).toThrow(/--port/);
    expect(() => parse(['--idle', '1.5'], {})).toThrow(/--idle must be a non-negative integer/);
  });

  it('requires at least one idle minute while allowing an ephemeral port', () => {
    expect(() => parse(['--idle', '0'], {})).toThrow('--idle must be at least 1 minute');
    expect(() => parse(['--idle', '-1'], {})).toThrow('--idle');
    expect(parse(['--idle', '1', '--port', '0'], {})).toMatchObject({ idleMs: 60_000, port: 0 });
  });

  it('rejects unknown flags and positionals', () => {
    expect(() => parse(['--nope'], {})).toThrow();
    expect(() => parse(['gmail'], {})).toThrow();
  });

  it('documents every flag and the path shape', () => {
    for (const flag of [
      '--port',
      '--host',
      '--idle',
      '--token',
      '--account',
      '--allow-origin',
      '--healthcheck',
      '--help',
    ]) {
      expect(usage).toContain(flag);
    }
    expect(usage).toContain('/<account>/<service>');
    expect(usage).toContain('GOOGLE_MCP_HOST_TOKEN');
  });
});
