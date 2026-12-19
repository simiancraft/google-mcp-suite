import { describe, expect, it } from 'bun:test';
import { chatAccount } from './account.js';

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
