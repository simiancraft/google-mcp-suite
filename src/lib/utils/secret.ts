import { createHash, timingSafeEqual } from 'node:crypto';

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Whether a presented secret equals the expected one. Both are hashed with
 * SHA-256 and the digests compared with `timingSafeEqual`, so the time taken
 * reveals neither the expected secret's content nor its length.
 */
export function sameSecret(presented: string, expected: string): boolean {
  return timingSafeEqual(digest(presented), digest(expected));
}
