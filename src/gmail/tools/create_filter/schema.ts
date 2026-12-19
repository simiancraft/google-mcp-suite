import { z } from 'zod';
import { ToolFilter } from '../../entities/ToolFilter.js';

export const schema = {
  input: z.strictObject({
    criteria: ToolFilter.shape.criteria
      .refine(
        (c) =>
          c.query === undefined ||
          (c.containWords === undefined && c.doesNotContainWords === undefined),
        'Use query or word lists separately.',
      )
      .refine(
        (c) => (c.size === undefined) === (c.sizeComparison === undefined),
        'Supply size and sizeComparison together.',
      )
      .refine(
        (c) => ![c.from, c.to].some((value) => value && /<[^>]+>/.test(value)),
        'Use a display name or an email address alone.',
      ),
    action: ToolFilter.shape.action,
  }),
  output: ToolFilter,
};
