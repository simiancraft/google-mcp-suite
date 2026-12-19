import { z } from 'zod';
import { readOptions } from '../../lib/read.js';

export const schema = {
  input: readOptions,
  output: z.object({
    content: z
      .record(z.string(), z.unknown())
      .describe('JSON representation of a Google Slides presentation.'),
  }),
};
