import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectToolFilter, wordQuery } from '../../lib/tool-filter.js';
import type { schema } from './schema.js';

export async function handler(
  gmail: gmail_v1.Gmail,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { containWords, doesNotContainWords, sizeComparison, ...criteria } = args.criteria;
  const { data } = await gmail.users.settings.filters.create({
    userId: 'me',
    requestBody: {
      criteria: forGoogle({
        ...criteria,
        query: criteria.query ?? wordQuery(containWords),
        negatedQuery: wordQuery(doesNotContainWords),
        sizeComparison:
          sizeComparison === 'SIZE_COMPARISON_UNSPECIFIED'
            ? 'unspecified'
            : sizeComparison?.toLowerCase(),
      }),
      action: forGoogle(args.action),
    },
  });
  return projectToolFilter(data);
}
