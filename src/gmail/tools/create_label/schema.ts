import { z } from 'zod';
import { Label } from '../../entities/Label.js';
import { LabelColor } from '../../entities/LabelColor.js';

export const schema = {
  input: z.strictObject({
    displayName: z.string().describe('Label name. Use / for nested labels.'),
    color: LabelColor.optional().describe(
      'Deprecated hex pair. A specific colorPreset takes precedence.',
    ),
    colorPreset: Label.shape.colorPreset,
    messageListVisibility: Label.shape.messageListVisibility.describe(
      'Visibility in the message list. Defaults to SHOW.',
    ),
    labelListVisibility: Label.shape.labelListVisibility.describe(
      'Visibility in the label list. Defaults to LABEL_SHOW.',
    ),
  }),
  output: Label,
};
