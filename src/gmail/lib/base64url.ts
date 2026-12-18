import { z } from 'zod';

/**
 * A nonempty base64url string (RFC 4648 §5): the encoding of Gmail's JSON
 * `raw` message field, and the one the S/MIME guide's sample uses for
 * `pkcs12`. The alphabet is URL-safe, and `=` padding is accepted only when it
 * brings the length to a multiple of four. Each field adds its own
 * `.describe()`.
 */
export const base64url = z
  .string()
  .min(1)
  .regex(/^[A-Za-z0-9_-]+={0,2}$/)
  .refine(
    (value) =>
      value.replace(/=+$/, '').length % 4 !== 1 && (!value.includes('=') || value.length % 4 === 0),
    { message: 'Expected base64url encoding.' },
  );
