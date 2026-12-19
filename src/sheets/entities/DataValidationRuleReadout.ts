import { z } from 'zod';
import { BooleanCondition } from './BooleanCondition.js';
import { ConditionValue } from './ConditionValue.js';
import { DataValidationRule } from './DataValidationRule.js';
import { DropdownStyle } from './DropdownStyle.js';

/**
 * The read-side shape of a data validation rule: the rule on one cell as a
 * grid read returns it, including the dropdown chip fields. Every field may
 * be absent, and the enums are the write path's closed vocabularies, so an
 * unrecognized upstream value drops its field and never its cell or its
 * condition value.
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/cells#DataValidationRule
 */
export const DataValidationRuleReadout = z.object({
  condition: z
    .object({
      type: BooleanCondition.shape.type.optional().describe('The type of condition.'),
      values: z
        .array(
          z.object({
            userEnteredValue: z
              .string()
              .optional()
              .describe(
                'A value the condition is based on, as entered; may be a live formula beginning with = or +.',
              ),
            relativeDate: ConditionValue.shape.relativeDate.describe(
              'A date relative to the current date. Relative dates are not supported in data validation, so this is present only if Google returns one.',
            ),
            dropdownStyle: DropdownStyle.optional().describe(
              'The dropdown styling of this value; supported for ONE_OF_LIST conditions.',
            ),
          }),
        )
        .optional()
        .describe(
          'The values of the condition, in order; a ONE_OF_LIST condition carries one per item in the list.',
        ),
      allowMultipleSelections: z
        .boolean()
        .optional()
        .describe(
          'Whether multiple selections are allowed; supported for ONE_OF_LIST and ONE_OF_RANGE conditions with the CHIP custom UI mode.',
        ),
    })
    .optional()
    .describe('The condition that data in the cell must match.'),
  inputMessage: z
    .string()
    .optional()
    .describe('A message to show the user when adding data to the cell.'),
  strict: z.boolean().optional().describe('True if invalid data should be rejected.'),
  showCustomUi: z
    .boolean()
    .optional()
    .describe(
      'True if the UI should be customized based on the kind of condition; ONE_OF_LIST and ONE_OF_RANGE conditions show a dropdown.',
    ),
  customUiMode: DataValidationRule.shape.customUiMode.describe(
    'The custom UI mode used for dropdowns, in effect only when showCustomUi is true: ARROW is an arrow dropdown and CHIP is a chip dropdown. Absent, dropdowns render as arrows.',
  ),
});

export type DataValidationRuleReadout = z.infer<typeof DataValidationRuleReadout>;
