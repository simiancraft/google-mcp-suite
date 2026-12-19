import { z } from 'zod';
import { Draft } from '../../entities/Draft.js';

export const schema = {
  input: z.strictObject({
    query: z.string().optional().describe('Gmail search query to filter drafts.'),
    view: z
      .enum(['DRAFT_VIEW_UNSPECIFIED', 'DRAFT_VIEW_METADATA_ONLY', 'DRAFT_VIEW_FULL'])
      .optional()
      .describe('Defaults to metadata only. Request DRAFT_VIEW_FULL for subject and body content.'),
    pageSize: z
      .number()
      .int()
      .min(1)
      .max(50)
      .optional()
      .describe('Maximum drafts per page (default 20, max 50).'),
    pageToken: z.string().optional().describe('Token specifying which result page to return.'),
  }),
  output: z.object({
    drafts: z.array(Draft).describe('The drafts on this page.'),
    nextPageToken: z
      .string()
      .optional()
      .describe('Token used to access the next page of this result.'),
  }),
};
