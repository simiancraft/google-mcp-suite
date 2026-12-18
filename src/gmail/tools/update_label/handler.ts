import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { narrow } from '../../../lib/utils/narrow.js';
import { LabelColorPreset, ToolLabel, tiles } from '../../entities/ToolLabel.js';
import { projectLabel } from '../../lib/label.js';
import type { schema } from './schema.js';

const labelVisibility = {
  LABEL_SHOW: 'labelShow',
  LABEL_SHOW_IF_UNREAD: 'labelShowIfUnread',
  LABEL_HIDE: 'labelHide',
};

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await gmail.users.labels.patch({
    userId: 'me',
    id: args.labelId,
    requestBody: forGoogle({
      name: args.displayName,
      color: args.colorPreset ? tiles[args.colorPreset] : args.color,
      messageListVisibility: args.messageListVisibility?.toLowerCase(),
      labelListVisibility: args.labelListVisibility && labelVisibility[args.labelListVisibility],
    }),
  });
  const label = projectLabel(data);
  const { color } = label;
  const preset =
    color &&
    LabelColorPreset.options.find(
      (key) =>
        tiles[key].backgroundColor === color.backgroundColor.toLowerCase() &&
        tiles[key].textColor === color.textColor.toLowerCase(),
    );
  return {
    ...label,
    messagesTotal: data.messagesTotal ?? undefined,
    messagesUnread: data.messagesUnread ?? undefined,
    colorPreset: color ? (preset ?? 'LABEL_COLOR_PRESET_UNSPECIFIED') : undefined,
    labelType: narrow(data.type?.toUpperCase(), ToolLabel.shape.labelType.unwrap().options),
    messageListVisibility: narrow(
      data.messageListVisibility?.toUpperCase(),
      ToolLabel.shape.messageListVisibility.unwrap().options,
    ),
    labelListVisibility: ToolLabel.shape.labelListVisibility
      .unwrap()
      .options.find((key) => labelVisibility[key] === data.labelListVisibility),
  };
}
