import { z } from 'zod';
import { Thread } from '../../entities/Thread.js';

export const schema = {
  input: z.strictObject({
    threadId: z.string().describe('The id of the thread to retrieve.'),
    messageFormat: z
      .enum(['MESSAGE_FORMAT_UNSPECIFIED', 'MINIMAL', 'FULL_CONTENT'])
      .optional()
      .describe(
        'MINIMAL returns message metadata and snippets. FULL_CONTENT (the default) adds bodies, attachment IDs, and attachment metadata.',
      ),
  }),
  output: Thread,
};
