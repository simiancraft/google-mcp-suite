import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { location } from '../../lib/address.js';
import { applyUpdate } from '../../lib/batch.js';
import type { schema } from './schema.js';

export async function handler(
  docs: docs_v1.Docs,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { index, segmentId, dateElementProperties } = args;
  const { documentId, revisionId } = await applyUpdate(docs, args.documentId, {
    insertDate: {
      dateElementProperties: forGoogle(dateElementProperties),
      ...(index === undefined
        ? { endOfSegmentLocation: forGoogle({ segmentId }) }
        : { location: location({ index, segmentId }) }),
    },
  });
  return { documentId, revisionId };
}
