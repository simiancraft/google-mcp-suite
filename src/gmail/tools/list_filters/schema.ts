import { z } from 'zod';
import { ToolFilter } from '../../entities/ToolFilter.js';

export const schema = {
  input: z.strictObject({
    pageSize: z
      .int()
      .min(1)
      .max(50)
      .optional()
      .describe('Maximum filters per page (default 20, maximum 50).'),
    pageToken: z.string().optional().describe('Token from the previous list_filters page.'),
  }),
  output: z.object({
    filters: z.array(ToolFilter).describe('Filters on this page.'),
    nextPageToken: z.string().optional().describe('Token for the next page, if any.'),
  }),
};
