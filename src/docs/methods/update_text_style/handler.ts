import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { range } from '../../lib/address.js';
import { applyUpdate } from '../../lib/batch.js';
import { toTextStyle } from '../../lib/style.js';
import type { schema } from './schema.js';

export async function handler(
  docs: docs_v1.Docs,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { textStyle } = args;
  const { documentId, revisionId } = await applyUpdate(docs, args.documentId, {
    updateTextStyle: {
      range: range(args.range),
      textStyle: toTextStyle(textStyle),
      // The key names are the REST JSON field names, which FieldMask accepts;
      // a compile pin in the test holds that naming.
      fields: Object.keys(textStyle).join(','),
    },
  });
  return { documentId, revisionId };
}
