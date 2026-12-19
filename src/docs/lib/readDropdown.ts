import type { docs_v1 } from '@googleapis/docs';

function properties(value?: docs_v1.Schema$DropdownProperties) {
  return (
    value && {
      dropdownDefinitionId: value.dropdownDefinitionId ?? undefined,
      selectedOptionId: value.selectedOptionId ?? undefined,
      displayValue: value.displayValue ?? undefined,
    }
  );
}

/** Keep the server's display value even when it differs from the option definition. */
export function projectDropdown(chip: docs_v1.Schema$Dropdown) {
  const changes = chip.suggestedDropdownPropertiesChanges;
  return {
    dropdownId: chip.dropdownId ?? undefined,
    dropdownProperties: properties(chip.dropdownProperties),
    suggestedInsertionIds: chip.suggestedInsertionIds ?? undefined,
    suggestedDeletionIds: chip.suggestedDeletionIds ?? undefined,
    suggestedDropdownPropertiesChanges: changes
      ? Object.fromEntries(
          Object.entries(changes).map(([id, change]) => {
            const state = change.dropdownPropertiesSuggestionState;
            return [
              id,
              {
                dropdownProperties: properties(change.dropdownProperties),
                dropdownPropertiesSuggestionState: state && {
                  selectedOptionIdSuggested: state.selectedOptionIdSuggested ?? undefined,
                },
              },
            ];
          }),
        )
      : undefined,
  };
}
