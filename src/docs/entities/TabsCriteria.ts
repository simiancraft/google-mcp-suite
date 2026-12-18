import { z } from 'zod';

/**
 * The tabs to which a request applies.
 *
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#TabsCriteria
 */
export const TabsCriteria = z.strictObject({
  tabIds: z.array(z.string().min(1)).min(1).describe('The IDs of the tabs to update.'),
});

export type TabsCriteria = z.infer<typeof TabsCriteria>;
