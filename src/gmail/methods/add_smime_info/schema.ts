import { z } from 'zod';
import { SmimeInfo } from '../../entities/SmimeInfo.js';
import { base64url } from '../../lib/base64url.js';

export const schema = {
  input: z.strictObject({
    sendAsEmail: z
      .string()
      .describe('The primary sending address; custom alias writes require gmail.settings.sharing.'),
    pkcs12: base64url.describe('Base64url PKCS#12 private/public key pair and certificate chain.'),
    encryptedKeyPassword: z
      .string()
      .optional()
      .describe('Password for an encrypted PKCS#12 key; never returned.'),
  }),
  output: SmimeInfo,
};
