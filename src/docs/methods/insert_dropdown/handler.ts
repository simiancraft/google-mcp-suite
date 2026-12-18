import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { insertion } from '../../lib/address.js';
import { applyUpdate } from '../../lib/batch.js';
import { projectDropdown } from '../../lib/readDropdown.js';
import type { schema } from './schema.js';

export async function handler(
  docs: docs_v1.Docs,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { reply, ...receipt } = await applyUpdate(docs, args, {
    insertDropdown: forGoogle({
      dropdownDefinitionId: args.dropdownDefinitionId,
      selectedOptionId: args.selectedOptionId,
      ...insertion(args),
    }),
  });
  const dropdown = reply?.insertDropdown?.dropdown;
  return { ...receipt, ...(dropdown && { dropdown: projectDropdown(dropdown) }) };
}
