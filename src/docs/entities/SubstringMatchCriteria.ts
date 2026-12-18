import { z } from 'zod';

/**
 * A literal substring or regular expression with optional case sensitivity.
 *
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#SubstringMatchCriteria
 */
export const SubstringMatchCriteria = z.strictObject({
  text: z.string().min(1).describe('The literal text or regular expression to search for.'),
  matchCase: z
    .boolean()
    .optional()
    .describe('Whether the search respects case. Defaults to false (case-insensitive).'),
  searchByRegex: z
    .boolean()
    .optional()
    .describe(
      'Set to true to interpret text as a regular expression. Defaults to literal matching.',
    ),
});

export type SubstringMatchCriteria = z.infer<typeof SubstringMatchCriteria>;
