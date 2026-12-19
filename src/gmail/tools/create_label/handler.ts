import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { tiles } from '../../entities/LabelColor.js';
import { labelVisibility, messageVisibility, projectLabel } from '../../lib/label.js';
import type { schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { colorPreset, labelListVisibility, messageListVisibility } = args;
  const { data } = await gmail.users.labels.create({
    userId: 'me',
    requestBody: forGoogle({
      name: args.displayName,
      color:
        colorPreset && colorPreset !== 'LABEL_COLOR_PRESET_UNSPECIFIED'
          ? tiles[colorPreset]
          : args.color,
      messageListVisibility:
        messageListVisibility && messageListVisibility !== 'MESSAGE_LIST_VISIBILITY_UNSPECIFIED'
          ? messageVisibility[messageListVisibility]
          : 'show',
      labelListVisibility:
        labelListVisibility && labelListVisibility !== 'LABEL_LIST_VISIBILITY_UNSPECIFIED'
          ? labelVisibility[labelListVisibility]
          : 'labelShow',
    }),
  });
  return projectLabel(data);
}
