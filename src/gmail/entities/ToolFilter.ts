import { z } from 'zod';
import { FilterAction } from './FilterAction.js';
import { FilterCriteria } from './FilterCriteria.js';

/** The Gmail MCP filter uses word lists and label actions only. */
export const ToolFilter = z.object({
  id: z.string().describe('The server-assigned filter ID.'),
  criteria: FilterCriteria.omit({ negatedQuery: true, excludeChats: true })
    .extend({
      from: z.string().optional().describe('Sender display name or email address.'),
      to: z.string().optional().describe('Recipient display name or email address.'),
      containWords: z
        .array(z.string())
        .optional()
        .describe('Match any of these words. Omit with query.'),
      doesNotContainWords: z
        .array(z.string())
        .optional()
        .describe('Exclude messages containing any of these words. Omit with query.'),
      query: z
        .string()
        .optional()
        .describe(
          'Gmail search expression combined with other criteria by AND. Cannot accompany word lists.',
        ),
      sizeComparison: z
        .enum(['SIZE_COMPARISON_UNSPECIFIED', 'SMALLER', 'LARGER'])
        .optional()
        .describe('Compare message bytes with size. Supply both fields together.'),
    })
    .describe('Matching criteria for incoming messages.'),
  action: FilterAction.omit({ forward: true }).describe(
    'Label changes for matching messages. Add at most one user label and one category label.',
  ),
});

export type ToolFilter = z.infer<typeof ToolFilter>;
