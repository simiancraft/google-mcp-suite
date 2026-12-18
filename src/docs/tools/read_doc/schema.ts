import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    documentId: z.string().describe('The document ID, also the file ID in Drive.'),
    commentsIncluded: z
      .boolean()
      .optional()
      .describe('Include comments in the response. Defaults to false.'),
  }),
  output: z.object({
    content: z
      .record(z.string(), z.unknown())
      .describe('The verbalized text content of the document.'),
  }),
};
