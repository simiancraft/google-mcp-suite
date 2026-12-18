import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { range } from '../../lib/address.js';
import { applyUpdate } from '../../lib/batch.js';
import type { schema } from './schema.js';

export async function handler(
  docs: docs_v1.Docs,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { reply, documentId, revisionId } = await applyUpdate(docs, args, {
    createNamedRange: { name: args.name, range: range(args.range) },
  });
  return {
    documentId,
    revisionId,
    namedRangeId: reply?.createNamedRange?.namedRangeId ?? '',
  };
}
