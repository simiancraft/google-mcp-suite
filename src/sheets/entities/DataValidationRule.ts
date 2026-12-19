import { z } from 'zod';
import { BooleanCondition } from './BooleanCondition.js';
import { ConditionValue } from './ConditionValue.js';
import { DataValidationRuleReadout } from './DataValidationRuleReadout.js';
import { DropdownStyle } from './DropdownStyle.js';

/**
 * One value of a data validation condition: a ConditionValue that may also
 * carry the styling of its dropdown option. The styling is a data validation
 * field, so it is added here and stays off the ConditionValue that
 * conditional formatting and filters share.
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/other#ConditionValue
 */
const DataValidationConditionValue = ConditionValue.extend({
  dropdownStyle: DropdownStyle.strict()
    .optional()
    .describe(
      'The dropdown styling to use for this value: the background and text color of its option. Supported for ONE_OF_LIST conditions.',
    ),
});

/**
 * The condition of a data validation rule: a BooleanCondition whose values
 * may be styled and which may allow multiple selections. Both additions are
 * data validation fields, so they are added here and stay off the
 * BooleanCondition that conditional formatting and filters share.
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/other#BooleanCondition
 */
const DataValidationCondition = BooleanCondition.extend({
  values: z
    .array(DataValidationConditionValue)
    .optional()
    .describe(
      'The values of the condition; how many are required depends on the type (comparisons take one, the BETWEEN family exactly two, ONE_OF_LIST any number, one per item in the list, the no-argument checks none, and BOOLEAN zero, one, or two).',
    ),
  allowMultipleSelections: z
    .boolean()
    .optional()
    .describe(
      'Whether multiple selections are allowed. Supported for ONE_OF_LIST and ONE_OF_RANGE conditions with the CHIP custom UI mode.',
    ),
});

/**
 * A data validation rule: a condition cell input must satisfy, optionally
 * strict (rejecting invalid input rather than flagging it) and optionally
 * rendered as a custom UI (ONE_OF_LIST and ONE_OF_RANGE become dropdowns,
 * drawn as arrows or as chips).
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/cells#DataValidationRule
 */
export const DataValidationRule = z.strictObject({
  condition: DataValidationCondition.describe(
    'The condition that data in the cell must match; relative dates are not supported in data validation.',
  ),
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
  customUiMode: DataValidationRuleReadout.shape.customUiMode.describe(
    'The custom UI mode to use for dropdowns, used only if showCustomUi is true: ARROW is an arrow dropdown and CHIP is a chip dropdown. Omitted, dropdowns render as arrows.',
  ),
});

export type DataValidationRule = z.infer<typeof DataValidationRule>;
