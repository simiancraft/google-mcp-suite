import { z } from 'zod';
import { BatchUpdateInput } from '../../entities/BatchUpdateInput.js';
import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';

export const schema = {
  input: z.strictObject({
    ...BatchUpdateInput.shape,
    tabId: z.string().min(1).optional().describe('The tab to update. Defaults to the first tab.'),
    footerId: z
      .string()
      .min(1)
      .describe(
        "The id of the footer to delete (a footerId from get_document or create_footer). If the footer is defined on the DocumentStyle, the first section of the document loses its footer of that type; if defined on a SectionStyle, that section continues the previous section's footer.",
      ),
  }),
  output: BatchUpdateReceipt,
};
