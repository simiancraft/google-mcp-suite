import { z } from 'zod';

/**
 * The REST body is a full Presentation resource, but `presentations.create`
 * uses only `title` and `presentationId` and ignores every other field,
 * including content; the input says so rather than accepting fields the API
 * would drop.
 */
export const schema = {
  input: z.strictObject({
    title: z
      .string()
      .describe(
        'The title of the presentation. The API ignores any other creation fields, including content.',
      ),
    presentationId: z
      .string()
      .optional()
      .describe(
        'The ID of the presentation. If provided, it is used as the ID of the new presentation; otherwise a new ID is generated.',
      ),
  }),
  output: z.object({
    presentationId: z.string().describe('The ID of the presentation.'),
    title: z.string().optional().describe('The title of the presentation.'),
  }),
};
