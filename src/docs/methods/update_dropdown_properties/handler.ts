import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { applyUpdate } from '../../lib/batch.js';
import type { schema } from './schema.js';

export async function handler(
  docs: docs_v1.Docs,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { reply: _reply, ...receipt } = await applyUpdate(docs, args, {
    updateDropdownProperties: forGoogle({
      tabId: args.tabId,
      dropdownId: args.dropdownId,
      dropdownProperties: args.dropdownProperties,
      fields: 'selectedOptionId',
    }),
  });
  return receipt;
}
