import { describe, expect, it } from 'bun:test';
import { base64url } from './base64url.js';

describe('base64url', () => {
  it('accepts padded and unpadded base64url', () => {
    for (const value of ['YQ', 'YQ==', 'YWI', 'YWI=', 'YWJj', '-_8']) {
      expect(base64url.parse(value)).toBe(value);
    }
  });

  it('rejects empty strings, impossible lengths, bad padding, and the standard alphabet', () => {
    for (const value of ['', 'a', 'YQ=', 'ab+c', 'ab/c', 'ab c']) {
      expect(base64url.safeParse(value).success).toBe(false);
    }
  });
});
