import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { range } from '../../lib/address.js';
import { applyUpdate } from '../../lib/batch.js';
import { toTextStyle } from '../../lib/style.js';
import { styleMask } from '../../lib/styleMask.js';
import type { schema } from './schema.js';

export async function handler(
  docs: docs_v1.Docs,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { textStyle = {} } = args;
  const { documentId, revisionId } = await applyUpdate(docs, args.documentId, {
    updateTextStyle: {
      range: range(args.range),
      textStyle: toTextStyle(textStyle),
      fields: styleMask(textStyle, args.resetFields),
    },
  });
  return { documentId, revisionId };
}
