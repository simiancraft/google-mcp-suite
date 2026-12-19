import { z } from 'zod';

export const readOptions = z.strictObject({
  presentationId: z.string().describe('The ID of the Google Slides presentation.'),
  fields: z
    .array(z.string())
    .optional()
    .describe(
      'Select only the required REST fields using dotted paths and parentheses for subfields. Include comments in a selective mask to retrieve them with commentsIncluded.',
    ),
  commentsIncluded: z
    .boolean()
    .optional()
    .describe('Include comments in the response. Defaults to false.'),
});

// Slides accepts dotted paths and nested selections directly in its partial response mask.
export function readParams({
  presentationId,
  fields,
  commentsIncluded,
}: z.infer<typeof readOptions>) {
  return {
    presentationId,
    ...(fields?.length && { fields: fields.join(',') }),
    ...(commentsIncluded && { commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' }),
  };
}
