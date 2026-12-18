import { z } from 'zod';

/**
 * A digital certificate uploaded to a specific send-as alias. These
 * certificates let you send encrypted and digitally signed emails, ensuring
 * message security and sender authenticity.
 *
 * The projection excludes the uploaded private key and password. Field docs
 * use `.describe()` so they reach the wire JSON Schema an MCP client reads.
 *
 * @see https://developers.google.com/workspace/gmail/api/guides
 */
export const SmimeInfo = z.object({
  id: z.string().optional().describe('The immutable S/MIME configuration ID.'),
  issuerCn: z.string().optional().describe('The certificate issuer common name.'),
  isDefault: z
    .boolean()
    .optional()
    .describe('Whether this is the default certificate for the sending address.'),
  expiration: z
    .string()
    .optional()
    .describe('Certificate expiration in milliseconds since the Unix epoch.'),
  pem: z
    .string()
    .optional()
    .describe(
      'PEM X509 certificate and public certificate chain; no private key or password is returned.',
    ),
});

export type SmimeInfo = z.infer<typeof SmimeInfo>;
