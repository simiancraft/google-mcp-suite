import { z } from 'zod';
import { Label } from './Label.js';

export { LabelColorPreset, tiles } from './LabelColor.js';

/** A Gmail MCP label with message counts, type, and display settings. */
export const ToolLabel = Label.extend({
  labelType: z.enum(['SYSTEM', 'USER']).optional().describe('System or user-defined label.'),
  messageListVisibility: z
    .enum(['SHOW', 'HIDE'])
    .optional()
    .describe('Label visibility in the message list.'),
  labelListVisibility: z
    .enum(['LABEL_SHOW', 'LABEL_SHOW_IF_UNREAD', 'LABEL_HIDE'])
    .optional()
    .describe('Label visibility in the label list.'),
});
