import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { location } from '../../lib/address.js';
import { applyUpdate } from '../../lib/batch.js';
import type { schema } from './schema.js';

export async function handler(
  docs: docs_v1.Docs,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { documentId, revisionId } = await applyUpdate(docs, args, {
    pinTableHeaderRows: {
      tableStartLocation: location(args.tableStartLocation),
      pinnedHeaderRowsCount: args.pinnedHeaderRowsCount,
    },
  });
  return { documentId, revisionId };
}
