import { z } from 'zod';

/** A 6-digit hex color (e.g. `#fb4c2f`), the form Gmail uses for label colors. */
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a 6-digit hex color, e.g. #fb4c2f');

/** Source: object (LabelColor) on the Gmail MCP reference. The color of a label. */
export const LabelColor = z.strictObject({
  textColor: hexColor.describe('The text color of the label, as a hex string.'),
  backgroundColor: hexColor.describe('The background color of the label, as a hex string.'),
});

export type LabelColor = z.infer<typeof LabelColor>;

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
