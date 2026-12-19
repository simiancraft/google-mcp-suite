import { z } from 'zod';
import { TextStyle } from './TextStyle.js';

/** An option in a tab's dropdown definition. Only color styling is supported. */
const DropdownOption = z.strictObject({
  optionId: z.string().optional().describe('Unique option ID. Omit to generate one.'),
  displayValue: z.string().describe('The displayed label of this option.'),
  textStyle: TextStyle.pick({ foregroundColor: true, backgroundColor: true })
    .optional()
    .describe('Foreground and background colors for the option.'),
});

/** Writable properties shared by creation and partial updates. */
export const DropdownDefinitionProperties = z.strictObject({
  title: z.string().optional().describe('The title of the dropdown definition.'),
  options: z
    .array(
      DropdownOption.extend({
        optionId: z
          .string()
          .regex(/^dropdownItem\.[a-zA-Z0-9_-]{2,14}$/)
          .optional()
          .describe('Unique option ID. Omit to generate one.'),
      }),
    )
    .min(2)
    .max(50)
    .describe('The complete ordered list of 2 to 50 options.'),
});

export const DropdownDefinitionChanges = DropdownDefinitionProperties.partial();

const ReadProperties = z.object({
  title: DropdownDefinitionProperties.shape.title,
  options: z.array(DropdownOption.partial()).optional().describe('Options in display order.'),
});

/** A definition and its pending changes, keyed within one DocumentTab.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#DropdownDefinition
 */
export const DropdownDefinition = z.object({
  dropdownDefinitionId: z.string().optional().describe('The ID of this definition.'),
  dropdownDefinitionProperties: ReadProperties.optional().describe('The title and options.'),
  suggestedInsertionId: z.string().optional().describe('Suggestion inserting this definition.'),
  suggestedDeletionId: z.string().optional().describe('Suggestion deleting this definition.'),
  suggestedDropdownDefinitionPropertiesChanges: z
    .record(
      z.string(),
      z.object({
        dropdownDefinitionProperties: ReadProperties.optional().describe('The proposed changes.'),
        dropdownDefinitionPropertiesSuggestionState: z
          .object({
            optionsSuggested: z.boolean().optional().describe('Whether options changed.'),
            titleSuggested: z.boolean().optional().describe('Whether the title changed.'),
          })
          .optional()
          .describe('Fields changed by the suggestion.'),
      }),
    )
    .optional()
    .describe('Proposed changes keyed by suggestion ID.'),
});
