import { z } from 'zod';

/** A source of information cited by a Chat message. */
export const CitedSource = z.strictObject({
  title: z.string().min(1).describe('Plain-text title of the source. Markdown is not supported.'),
  url: z
    .string()
    .regex(/^https?:\/\/\S+$/i)
    .describe('URL of the cited resource, http:// or https://.'),
  snippet: z
    .string()
    .max(1000)
    .optional()
    .describe('Short plain-text excerpt from the source, at most 1,000 characters.'),
  imageUrl: z
    .string()
    .regex(/^https:\/\/\S+$/i)
    .optional()
    .describe('URL of an image preview thumbnail, https:// only.'),
  footer: z
    .string()
    .optional()
    .describe('Attribution text shown in the card footer, such as a domain or author.'),
});
