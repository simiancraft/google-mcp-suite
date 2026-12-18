import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { forGoogle } from '../../lib/optionality.js';
import type { DropdownDefinitionChanges } from '../entities/DropdownDefinition.js';
import { toTextStyle } from './style.js';

export function dropdownProperties(
  properties: z.infer<typeof DropdownDefinitionChanges>,
): docs_v1.Schema$DropdownDefinitionProperties {
  return forGoogle({
    title: properties.title,
    options: properties.options?.map(({ textStyle, ...option }) =>
      forGoogle({
        ...option,
        textStyle: textStyle && toTextStyle(textStyle),
      }),
    ),
  });
}
