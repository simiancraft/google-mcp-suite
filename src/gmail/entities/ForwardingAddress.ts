import { z } from 'zod';

/**
 * A specific, verified email address configured to receive auto-forwarded
 * messages from a user's account. Before you can use an address in a
 * forwarding rule or filter, you must register and verify it to prove
 * ownership.
 *
 * Field docs use `.describe()` so they reach the wire JSON Schema an MCP client
 * reads.
 *
 * @see https://developers.google.com/workspace/gmail/api/guides
 */
export const ForwardingAddress = z.object({
  forwardingEmail: z
    .string()
    .optional()
    .describe('Email address to which messages can be forwarded.'),
  verificationStatus: z
    .enum(['accepted', 'pending'])
    .optional()
    .describe('Read-only forwarding verification: ready to use, or awaiting owner verification.'),
});

export type ForwardingAddress = z.infer<typeof ForwardingAddress>;
