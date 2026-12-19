import { describe, expect, it } from 'bun:test';
import { chatAccount, personKey } from './account.js';

describe('chatAccount', () => {
  it('lowercases the address', () => {
    expect(chatAccount('Me@Example.ORG')).toEqual({ email: 'me@example.org', consumer: false });
  });

  it('recognizes a consumer account by its Gmail domain, in any case', () => {
    expect(chatAccount('me@gmail.com')).toEqual({ email: 'me@gmail.com', consumer: true });
    expect(chatAccount('Me@GoogleMail.com')).toEqual({
      email: 'me@googlemail.com',
      consumer: true,
    });
  });

  it('takes every other domain as a Workspace organization', () => {
    for (const email of [
      'me@example.org',
      'me@gmail.com.example.org',
      'me@notgmail.com',
      'me@mail.gmail.com',
      'gmail.com@example.org',
      'me@gmail.co',
    ]) {
      expect(chatAccount(email).consumer).toBe(false);
    }
  });
});

describe('personKey', () => {
  it('gives every spelling of one Gmail address the same key, whatever its dots, case, or Gmail domain', () => {
    for (const email of [
      'firstlast@gmail.com',
      'first.last@gmail.com',
      'f.i.r.s.t.l.a.s.t@gmail.com',
      'First.Last@GMAIL.com',
      'first.last@googlemail.com',
      'firstlast@GoogleMail.com',
    ]) {
      expect(personKey(email)).toBe('firstlast@gmail.com');
    }
  });

  it('keeps two different Gmail usernames apart', () => {
    expect(personKey('first.last@gmail.com')).not.toBe(personKey('first.lost@gmail.com'));
  });

  it('keeps the dots of every other domain, lowercasing only', () => {
    for (const [email, key] of [
      ['First.Last@Example.org', 'first.last@example.org'],
      ['firstlast@example.org', 'firstlast@example.org'],
      ['first.last@gmail.com.example.org', 'first.last@gmail.com.example.org'],
      ['first.last@mail.gmail.com', 'first.last@mail.gmail.com'],
      ['first.last@notgmail.com', 'first.last@notgmail.com'],
      ['first.last@gmail.co', 'first.last@gmail.co'],
    ] as const) {
      expect(personKey(email)).toBe(key);
    }
  });
});
