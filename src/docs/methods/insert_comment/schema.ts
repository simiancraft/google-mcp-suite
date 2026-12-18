import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { CommentReceipt } from '../../entities/CommentReceipt.js';
import { CommentThread } from '../../entities/CommentThread.js';
import { Range } from '../../entities/Range.js';

const withinLimit = (value: string) => Buffer.byteLength(value, 'utf8') <= 2048;
const limitMessage = 'Must not exceed 2048 UTF-8 bytes.';

export const schema = {
  input: z.strictObject({
    ...BatchUpdateInput.shape,
    content: z
      .string()
      .min(1)
      .refine(withinLimit, limitMessage)
      .describe('Plain text of the comment, up to 2048 UTF-8 bytes.'),
    range: Range.safeExtend({
      tabId: z
        .string()
        .min(1)
        .optional()
        .describe('Tab containing the range. Defaults to the first tab.'),
    }).describe('The document range to anchor the comment to.'),
    assigneeEmailAddress: z
      .string()
      .refine(withinLimit, limitMessage)
      .optional()
      .describe(
        'Email address of the assignee, up to 2048 UTF-8 bytes. Leave empty for an unassigned comment.',
      ),
  }),
  output: CommentReceipt.extend({
    commentThread: CommentThread.optional().describe(
      'The newly created thread when returned by Docs.',
    ),
  }),
};
