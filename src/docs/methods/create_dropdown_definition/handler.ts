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
  const { reply, ...receipt } = await applyUpdate(docs, args, {
    createDropdownDefinition: forGoogle({
      tabId: args.tabId,
      dropdownDefinition: forGoogle({
        dropdownDefinitionId: args.dropdownDefinition.dropdownDefinitionId,
        dropdownDefinitionProperties: dropdownProperties(
          args.dropdownDefinition.dropdownDefinitionProperties,
        ),
      }),
    }),
  });
  return {
    ...receipt,
    dropdownDefinitionId:
      reply?.createDropdownDefinition?.dropdownDefinition?.dropdownDefinitionId ?? '',
  };
}
