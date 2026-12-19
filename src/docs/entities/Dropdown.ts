import { z } from 'zod';

const DropdownProperties = z.object({
  dropdownDefinitionId: z.string().optional().describe('The definition that supplies the options.'),
  selectedOptionId: z.string().optional().describe('The selected option ID.'),
  displayValue: z.string().optional().describe('The selected label as returned by Docs.'),
});

/** A dropdown chip and proposed changes to its selection.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#Dropdown
 */
export const Dropdown = z.object({
  dropdownId: z.string().optional().describe('The chip ID for update_dropdown_properties.'),
  dropdownProperties: DropdownProperties.optional().describe('The current selection.'),
  suggestedInsertionIds: z
    .array(z.string())
    .optional()
    .describe('Suggestions inserting this chip.'),
  suggestedDeletionIds: z.array(z.string()).optional().describe('Suggestions removing this chip.'),
  suggestedDropdownPropertiesChanges: z
    .record(
      z.string(),
      z.object({
        dropdownProperties: DropdownProperties.optional().describe('The proposed selection.'),
        dropdownPropertiesSuggestionState: z
          .object({
            selectedOptionIdSuggested: z
              .boolean()
              .optional()
              .describe('Whether the selected option changed.'),
          })
          .optional()
          .describe('The fields changed by the suggestion.'),
      }),
    )
    .optional()
    .describe('Proposed changes keyed by suggestion ID.'),
});

export const DropdownElement = Dropdown.extend({
  startIndex: z.number().int().optional().describe('Start index in UTF-16 code units.'),
  endIndex: z.number().int().optional().describe('Exclusive end index in UTF-16 code units.'),
});
