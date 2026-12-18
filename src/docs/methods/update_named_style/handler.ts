import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { applyUpdate } from '../../lib/batch.js';
import { toParagraphStyle, toTextStyle } from '../../lib/style.js';
import type { schema } from './schema.js';

export async function handler(
  docs: docs_v1.Docs,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const styles = forGoogle({
    textStyle: args.textStyle && toTextStyle(args.textStyle),
    paragraphStyle: args.paragraphStyle && toParagraphStyle(args.paragraphStyle),
  });
  // Docs requires each group alongside its paths, relative to namedStyle.
  const fields = ['namedStyleType'];
  for (const [group, style] of Object.entries(styles)) {
    fields.push(group, ...Object.keys(style).map((key) => `${group}.${key}`));
  }
  const { documentId, revisionId } = await applyUpdate(docs, args.documentId, {
    updateNamedStyle: forGoogle({
      tabId: args.tabId,
      namedStyle: { namedStyleType: args.namedStyleType, ...styles },
      fields: fields.join(','),
    }),
  });
  return { documentId, revisionId };
}
