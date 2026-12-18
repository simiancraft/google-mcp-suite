import { z } from 'zod';
import { Label } from './Label.js';

function tile(backgroundColor: string, textColor: string) {
  return { backgroundColor, textColor };
}

/** Gmail's contrast-safe label tiles, keyed by the MCP LabelColorPreset. */
export const tiles = {
  LABEL_COLOR_PRESET_BLACK: tile('#000000', '#ffffff'),
  LABEL_COLOR_PRESET_DARK_GRAY: tile('#434343', '#ffffff'),
  LABEL_COLOR_PRESET_GRAY: tile('#666666', '#ffffff'),
  LABEL_COLOR_PRESET_LIGHT_GRAY: tile('#cccccc', '#000000'),
  LABEL_COLOR_PRESET_WHITE: tile('#ffffff', '#000000'),
  LABEL_COLOR_PRESET_RED: tile('#fb4c2f', '#ffffff'),
  LABEL_COLOR_PRESET_ORANGE: tile('#ffad47', '#000000'),
  LABEL_COLOR_PRESET_YELLOW: tile('#fad165', '#000000'),
  LABEL_COLOR_PRESET_GREEN: tile('#16a765', '#ffffff'),
  LABEL_COLOR_PRESET_MINT: tile('#43d692', '#000000'),
  LABEL_COLOR_PRESET_TEAL: tile('#2da2bb', '#ffffff'),
  LABEL_COLOR_PRESET_BLUE: tile('#4a86e8', '#ffffff'),
  LABEL_COLOR_PRESET_PURPLE: tile('#a479e2', '#ffffff'),
  LABEL_COLOR_PRESET_PINK: tile('#f691b2', '#000000'),
  LABEL_COLOR_PRESET_DARK_RED: tile('#822111', '#ffffff'),
  LABEL_COLOR_PRESET_DARK_ORANGE: tile('#a46a21', '#ffffff'),
  LABEL_COLOR_PRESET_DARK_GREEN: tile('#076239', '#ffffff'),
  LABEL_COLOR_PRESET_DARK_BLUE: tile('#1c4587', '#ffffff'),
  LABEL_COLOR_PRESET_DARK_PURPLE: tile('#41236d', '#ffffff'),
  LABEL_COLOR_PRESET_DARK_PINK: tile('#83334c', '#ffffff'),
  LABEL_COLOR_PRESET_BROWN: tile('#7a4706', '#ffffff'),
};

export const LabelColorPreset = z.enum(Object.keys(tiles) as (keyof typeof tiles)[]);

/** A Gmail MCP label with message counts, type, and display settings. */
export const ToolLabel = Label.extend({
  color: Label.shape.color.describe('Deprecated raw colors. Use colorPreset.'),
  threadsTotal: z.int().optional().describe('Total threads with this label.'),
  threadsUnread: z.int().optional().describe('Unread threads with this label.'),
  messagesTotal: z.int().optional().describe('Total messages with this label.'),
  messagesUnread: z.int().optional().describe('Unread messages with this label.'),
  colorPreset: z
    .enum([...LabelColorPreset.options, 'LABEL_COLOR_PRESET_UNSPECIFIED'] as const)
    .optional()
    .describe('Gmail color tile, or unspecified for custom colors.'),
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
