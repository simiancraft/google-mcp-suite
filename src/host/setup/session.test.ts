import { describe, expect, it } from 'bun:test';
import {
  ATTEMPTS_PER_MINUTE,
  CODE_TTL_MS,
  type Entropy,
  gate,
  SESSION_IDLE_MS,
  SESSION_MAX_MS,
} from './session.js';

function fake(): Entropy & { advance: (ms: number) => void } {
  let now = 1_000_000;
  let counter = 0;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
    random: (bytes: number) => {
      counter += 1;
      return Buffer.alloc(bytes, counter);
    },
  };
}

describe('gate', () => {
  it('mints one code at a time, in groups of four, and another after expiry', () => {
    const entropy = fake();
    const g = gate(entropy);
    const code = g.mint();
    expect(code).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{1,4}){6}$/);
    expect(code?.replace(/-/g, '')).toHaveLength(26);
    expect(g.mint()).toBeUndefined();
    entropy.advance(CODE_TTL_MS);
    const next = g.mint();
    expect(next).toBeDefined();
    expect(next).not.toBe(code);
  });

  it('spends the code on a match, whatever its case, spacing, or dashes', () => {
    const g = gate(fake());
    const code = g.mint() as string;
    const typed = ` ${code.toLowerCase().replace(/-/g, ' ')} `;
    const login = g.login(typed);
    expect(login).toMatchObject({ kind: 'ok', replaced: false });
    expect(g.login(code)).toEqual({ kind: 'wrong' });
    expect(g.mint()).toBeDefined();
  });

  it('keeps the code through wrong attempts, and refuses an expired one', () => {
    const entropy = fake();
    const g = gate(entropy);
    const code = g.mint() as string;
    expect(g.login('AAAA-BBBB')).toEqual({ kind: 'wrong' });
    expect(g.login('')).toEqual({ kind: 'wrong' });
    expect(g.login(code).kind).toBe('ok');
    const later = g.mint() as string;
    entropy.advance(CODE_TTL_MS);
    expect(g.login(later)).toEqual({ kind: 'wrong' });
  });

  it('refuses a login when no code was minted', () => {
    expect(gate(fake()).login('ANYTHING')).toEqual({ kind: 'wrong' });
  });

  it('limits attempts to five a minute for everyone, then allows them again', () => {
    const entropy = fake();
    const g = gate(entropy);
    const code = g.mint() as string;
    for (let i = 0; i < ATTEMPTS_PER_MINUTE; i += 1) {
      expect(g.login('WRONG').kind).toBe('wrong');
      entropy.advance(1000);
    }
    expect(g.login(code)).toEqual({ kind: 'limited', retryAfterSeconds: 55 });
    entropy.advance(55_000);
    expect(g.login(code).kind).toBe('ok');
  });

  it('reports at least one second to wait', () => {
    const entropy = fake();
    const g = gate(entropy);
    for (let i = 0; i < ATTEMPTS_PER_MINUTE; i += 1) g.login('WRONG');
    entropy.advance(59_999);
    expect(g.login('WRONG')).toEqual({ kind: 'limited', retryAfterSeconds: 1 });
  });

  it('holds one session, named by its id, with a CSRF token', () => {
    const g = gate(fake());
    const first = g.login(g.mint() as string);
    if (first.kind !== 'ok') throw new Error('login failed');
    expect(first.id).not.toBe(first.csrf);
    expect(g.session(first.id)?.csrf).toBe(first.csrf);
    expect(g.session('not-the-id')).toBeUndefined();
    expect(g.session(undefined)).toBeUndefined();
    const second = g.login(g.mint() as string);
    expect(second).toMatchObject({ kind: 'ok', replaced: true });
    expect(g.session(first.id)).toBeUndefined();
  });

  it('ends a session after 15 idle minutes, and after an hour however busy', () => {
    const entropy = fake();
    const g = gate(entropy);
    const idle = g.login(g.mint() as string);
    if (idle.kind !== 'ok') throw new Error('login failed');
    entropy.advance(SESSION_IDLE_MS + 1);
    expect(g.session(idle.id)).toBeUndefined();

    const busy = g.login(g.mint() as string);
    if (busy.kind !== 'ok') throw new Error('login failed');
    for (let elapsed = 0; elapsed < SESSION_MAX_MS; elapsed += 10 * 60_000) {
      expect(g.session(busy.id)).toBeDefined();
      entropy.advance(10 * 60_000);
    }
    entropy.advance(1);
    expect(g.session(busy.id)).toBeUndefined();
  });

  it('logs out only the session its id names', () => {
    const g = gate(fake());
    const login = g.login(g.mint() as string);
    if (login.kind !== 'ok') throw new Error('login failed');
    g.logout('someone-else');
    expect(g.session(login.id)).toBeDefined();
    g.logout(login.id);
    expect(g.session(login.id)).toBeUndefined();
    g.logout(undefined);
  });

  it('uses the system clock and randomness by default', () => {
    const g = gate();
    const login = g.login(g.mint() as string);
    expect(login.kind).toBe('ok');
  });
});
