import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { applyUpdate } from '../../lib/batch.js';
import { dropdownProperties } from '../../lib/dropdown.js';
import type { schema } from './schema.js';

export async function handler(
  docs: docs_v1.Docs,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const properties = dropdownProperties(args.dropdownDefinitionProperties);
  const { reply: _reply, ...receipt } = await applyUpdate(docs, args, {
    updateDropdownDefinitionProperties: forGoogle({
      tabId: args.tabId,
      dropdownDefinitionId: args.dropdownDefinitionId,
      dropdownDefinitionProperties: properties,
      fields: Object.keys(properties).join(','),
      selectedOptionIdReplacements: args.selectedOptionIdReplacements,
    }),
  });
  return receipt;
}
