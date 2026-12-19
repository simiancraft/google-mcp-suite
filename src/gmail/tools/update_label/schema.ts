import { z } from 'zod';
import { LabelColorPreset, ToolLabel } from '../../entities/ToolLabel.js';

export const schema = {
  input: z.strictObject({
    labelId: z.string().describe('The label ID to update, available from list_labels.'),
    displayName: z.string().optional().describe('New display name for the label.'),
    color: ToolLabel.shape.color,
    colorPreset: LabelColorPreset.optional().describe(
      'New Gmail color tile. Omit to preserve the current color.',
    ),
    messageListVisibility: ToolLabel.shape.messageListVisibility,
    labelListVisibility: ToolLabel.shape.labelListVisibility,
  }),
  output: ToolLabel,
};
