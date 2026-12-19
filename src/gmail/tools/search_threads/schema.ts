import { z } from 'zod';
import { Message } from '../../entities/Message.js';
import { Thread } from '../../entities/Thread.js';

export const preview = Message.pick({
  id: true,
  sender: true,
  toRecipients: true,
  ccRecipients: true,
  bccRecipients: true,
  addressDisplayNames: true,
  date: true,
  labelIds: true,
  viewUrl: true,
  subject: true,
  snippet: true,
});

export const schema = {
  input: z.strictObject({
    query: z
      .string()
      .optional()
      .describe('Gmail search query (the same syntax as the Gmail search box).'),
    pageSize: z
      .number()
      .int()
      .max(50)
      .optional()
      .describe('Maximum threads per page (default 20, max 50).'),
    pageToken: z.string().optional().describe('Token specifying which result page to return.'),
    view: z
      .enum([
        'THREAD_VIEW_UNSPECIFIED',
        'THREAD_VIEW_METADATA_ONLY',
        'THREAD_VIEW_MINIMAL',
        'THREAD_VIEW_IDS_ONLY',
        'THREAD_VIEW_SUMMARY',
      ])
      .optional()
      .describe(
        'Minimal (default) includes subjects and snippets. Metadata only excludes both. Summary returns just the latest message. IDs only skips message retrieval.',
      ),
    includeTrash: z.boolean().optional().describe('Include threads from SPAM and TRASH.'),
  }),
  output: z.object({
    threads: z
      .array(
        Thread.extend({
          messages: z
            .array(preview)
            .max(5)
            .optional()
            .describe('Up to five recent messages in chronological order, omitted for IDs only.'),
        }),
      )
      .describe('The threads matching the query.'),
    resultCountEstimate: z
      .string()
      .optional()
      .describe('Estimated result count for the query, to be treated as a lower bound.'),
    nextPageToken: z
      .string()
      .optional()
      .describe('Token used to access the next page of this result.'),
  }),
};
