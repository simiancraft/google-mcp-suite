import { describe, expect, it } from 'bun:test';
import { sameSecret } from './secret.js';

describe('sameSecret', () => {
  it('matches only the identical secret', () => {
    expect(sameSecret('s3cret-token', 's3cret-token')).toBe(true);
    expect(sameSecret('s3cret-tokem', 's3cret-token')).toBe(false);
  });

  it('compares secrets of different lengths without throwing', () => {
    expect(sameSecret('', 's3cret-token')).toBe(false);
    expect(sameSecret('s3cret-token-and-more', 's3cret-token')).toBe(false);
  });

  it('compares the full UTF-8 value', () => {
    expect(sameSecret('caf\u00e9', 'caf\u00e9')).toBe(true);
    expect(sameSecret('cafe\u0301', 'caf\u00e9')).toBe(false);
  });
});
