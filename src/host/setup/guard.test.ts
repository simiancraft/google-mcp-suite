import { describe, expect, it } from 'bun:test';
import type { IncomingMessage } from 'node:http';
import { isFormPost, judgeHost, parseSetupOrigin, sameOrigin } from './guard.js';

function request(headers: [string, string][], url = '/'): IncomingMessage {
  const lower: Record<string, string> = {};
  for (const [name, value] of headers) lower[name.toLowerCase()] ??= value;
  return { headers: lower, rawHeaders: headers.flat(), url } as unknown as IncomingMessage;
}

const origin = new URL('https://setup.example');

describe('judgeHost', () => {
  it('allows a loopback IP literal on any port as plain http', () => {
    for (const host of ['127.0.0.1:8766', '127.0.0.1:18766', '127.0.0.1', '[::1]:8766']) {
      expect(judgeHost(request([['Host', host]]), undefined)).toEqual({
        kind: 'allowed',
        authority: { origin: `http://${host}`, secure: false },
      });
    }
  });

  it('redirects localhost to 127.0.0.1, keeping the port and path', () => {
    expect(judgeHost(request([['host', 'localhost:8766']], '/x?y=1'), undefined)).toEqual({
      kind: 'redirect',
      location: 'http://127.0.0.1:8766/x?y=1',
    });
    expect(judgeHost(request([['host', 'LOCALHOST']]), undefined)).toEqual({
      kind: 'redirect',
      location: 'http://127.0.0.1/',
    });
  });

  it('allows the setup origin as https, case-insensitively', () => {
    expect(judgeHost(request([['Host', 'Setup.Example']]), origin)).toEqual({
      kind: 'allowed',
      authority: { origin: 'https://setup.example', secure: true },
    });
  });

  it('refuses every other name, a missing Host, and duplicated Host headers', () => {
    for (const host of [
      'evil.example',
      '127.0.0.1.evil.example',
      '192.168.1.10:8766',
      'setup.example',
      '127.0.0.2:8766',
    ]) {
      expect(judgeHost(request([['Host', host]]), undefined)).toEqual({ kind: 'refused' });
    }
    expect(judgeHost(request([['Host', 'setup.example:444']]), origin)).toEqual({
      kind: 'refused',
    });
    expect(judgeHost(request([]), undefined)).toEqual({ kind: 'refused' });
    expect(
      judgeHost(
        request([
          ['Host', '127.0.0.1:8766'],
          ['Host', 'evil.example'],
        ]),
        undefined,
      ),
    ).toEqual({ kind: 'refused' });
  });
});

describe('sameOrigin', () => {
  const page = 'http://127.0.0.1:8766';

  it('matches the Origin header exactly', () => {
    expect(sameOrigin(request([['Origin', page]]), page)).toBe(true);
    expect(sameOrigin(request([['Origin', 'http://127.0.0.1:9999']]), page)).toBe(false);
    expect(sameOrigin(request([['Origin', 'null']]), page)).toBe(false);
  });

  it('falls back to Sec-Fetch-Site only when no Origin is sent', () => {
    expect(sameOrigin(request([['Sec-Fetch-Site', 'same-origin']]), page)).toBe(true);
    expect(sameOrigin(request([['Sec-Fetch-Site', 'same-site']]), page)).toBe(false);
    expect(sameOrigin(request([]), page)).toBe(false);
    expect(
      sameOrigin(
        request([
          ['Origin', 'https://evil.example'],
          ['Sec-Fetch-Site', 'same-origin'],
        ]),
        page,
      ),
    ).toBe(false);
  });
});

describe('isFormPost', () => {
  it('accepts only an urlencoded form body', () => {
    expect(isFormPost(request([['Content-Type', 'application/x-www-form-urlencoded']]))).toBe(true);
    expect(
      isFormPost(request([['Content-Type', 'Application/X-WWW-Form-Urlencoded; charset=UTF-8']])),
    ).toBe(true);
    for (const type of ['application/json', 'multipart/form-data; boundary=x', 'text/plain']) {
      expect(isFormPost(request([['Content-Type', type]]))).toBe(false);
    }
    expect(isFormPost(request([]))).toBe(false);
  });
});

describe('parseSetupOrigin', () => {
  it('accepts an https origin, with or without a trailing slash', () => {
    expect(parseSetupOrigin('https://setup.example').origin).toBe('https://setup.example');
    expect(parseSetupOrigin('https://setup.example:8443/').host).toBe('setup.example:8443');
  });

  it('refuses plain http, paths, credentials, and junk', () => {
    for (const raw of [
      'http://nas.local:8766',
      'http://127.0.0.1:8766',
      'https://setup.example/setup',
      'https://user:pw@setup.example',
      'https://setup.example?x=1',
      'setup.example',
      'https://Setup.Example',
    ]) {
      expect(() => parseSetupOrigin(raw)).toThrow(/--setup-origin must be an https origin/);
    }
  });
});
