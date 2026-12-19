import { z } from 'zod';
import { CitedSource } from './CitedSource.js';

/** An inline citation that a chat-citation tag in the message text refers to. */
export const Citation = z.strictObject({
  id: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,63}$/)
    .describe(
      'Identifier matching the data-id attribute of a chat-citation tag in messageText. ASCII letters, digits, underscores, or hyphens, 1 to 63 characters, unique in the message.',
    ),
  citedSources: z
    .array(CitedSource)
    .min(1)
    .describe('One or more sources shown in the citation hovercard.'),
});
