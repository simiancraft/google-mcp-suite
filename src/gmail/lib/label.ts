import type { gmail_v1 } from '@googleapis/gmail';
import type { Label } from '../entities/Label.js';
import { LabelColorPreset, tiles } from '../entities/LabelColor.js';

export const messageVisibility = {
  SHOW: 'show',
  HIDE: 'hide',
} as const;

export const labelVisibility = {
  LABEL_SHOW: 'labelShow',
  LABEL_SHOW_IF_UNREAD: 'labelShowIfUnread',
  LABEL_HIDE: 'labelHide',
} as const;

function fromRest<T extends string>(mapping: Record<T, string>, value: string | null | undefined) {
  return (Object.keys(mapping) as T[]).find((key) => mapping[key] === value);
}

/** Project only the details Gmail returned, including zero counts. */
export function projectLabel(label: gmail_v1.Schema$Label): Label {
  const color =
    label.color?.textColor && label.color.backgroundColor
      ? { textColor: label.color.textColor, backgroundColor: label.color.backgroundColor }
      : undefined;
  const colorPreset = color
    ? (LabelColorPreset.options.find((key) => {
        const tile = tiles[key];
        return (
          tile.textColor === color.textColor.toLowerCase() &&
          tile.backgroundColor === color.backgroundColor.toLowerCase()
        );
      }) ?? 'LABEL_COLOR_PRESET_UNSPECIFIED')
    : undefined;
  return {
    labelId: label.id ?? '',
    name: label.name ?? '',
    color,
    colorPreset,
    labelType: fromRest({ SYSTEM: 'system', USER: 'user' }, label.type),
    messageListVisibility: fromRest(messageVisibility, label.messageListVisibility),
    labelListVisibility: fromRest(labelVisibility, label.labelListVisibility),
    messagesTotal: label.messagesTotal ?? undefined,
    messagesUnread: label.messagesUnread ?? undefined,
    threadsTotal: label.threadsTotal ?? undefined,
    threadsUnread: label.threadsUnread ?? undefined,
  };
}
