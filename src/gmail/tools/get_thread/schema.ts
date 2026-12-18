import { z } from 'zod';
import { Thread } from '../../entities/Thread.js';

export const schema = {
  input: z.strictObject({
    threadId: z.string().describe('The id of the thread to retrieve.'),
    messageFormat: z
      .enum([
        'MESSAGE_FORMAT_UNSPECIFIED',
        'MINIMAL',
        'FULL_CONTENT',
        'METADATA_ONLY',
        'PLAIN_TEXT',
      ])
      .optional()
      .describe(
        'METADATA_ONLY excludes subjects and snippets. MINIMAL includes them. PLAIN_TEXT (default) adds available plain-text bodies and attachment details. FULL_CONTENT also includes HTML. HTML-only messages have no plain-text body.',
      ),
  }),
  output: Thread,
};
