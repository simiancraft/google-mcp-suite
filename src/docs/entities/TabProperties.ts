import { z } from 'zod';

/** Editable properties of a document tab. */
export const TabProperties = z.strictObject({
  title: z.string().min(1).optional().describe('The user-visible name of the tab.'),
  parentTabId: z
    .string()
    .optional()
    .describe('The parent tab ID. Use an empty string for a root-level tab.'),
  index: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe('The zero-based position within the parent.'),
  iconEmoji: z
    .string()
    .optional()
    .describe('A single emoji, or an empty string for the default icon.'),
});
