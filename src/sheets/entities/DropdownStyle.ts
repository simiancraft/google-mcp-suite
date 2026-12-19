import { z } from 'zod';
import { ColorStyle } from './ColorStyle.js';

/**
 * Styling for one option of a dropdown: its chip's background and text
 * color. Carried per option on a ONE_OF_LIST data validation condition.
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/other#DropdownStyle
 */
export const DropdownStyle = z.object({
  backgroundColorStyle: ColorStyle.optional().describe('Background color of the dropdown.'),
  foregroundColorStyle: ColorStyle.optional().describe('Text color of the dropdown.'),
});

export type DropdownStyle = z.infer<typeof DropdownStyle>;
