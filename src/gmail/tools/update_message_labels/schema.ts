import { z } from 'zod';

const labelId = z
  .string()
  .refine((id) => id !== 'TRASH' && id !== 'SPAM', 'This tool cannot change TRASH or SPAM.');

export const schema = {
  input: z
    .strictObject({
      messageId: z.string().describe('ID of the message to update.'),
      addLabelIds: z
        .array(labelId)
        .optional()
        .describe('System or user label IDs to add, excluding TRASH and SPAM.'),
      removeLabelIds: z
        .array(labelId)
        .optional()
        .describe('System or user label IDs to remove, excluding TRASH and SPAM.'),
    })
    .refine(
      (args) => !!args.addLabelIds?.length || !!args.removeLabelIds?.length,
      'Provide at least one label ID to add or remove.',
    ),
  output: z.object({
    messageId: z.string().describe('ID of the modified message.'),
    labelIds: z.array(z.string()).describe('All label IDs on the message after the update.'),
  }),
};
