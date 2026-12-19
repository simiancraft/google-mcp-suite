import { z } from 'zod';
import { readOptions } from '../../lib/read.js';

export const schema = {
  input: readOptions.extend({
    pageId: z.string().describe('The object ID of the slide page to retrieve.'),
  }),
  output: z.object({
    content: z
      .record(z.string(), z.unknown())
      .describe('JSON representation of a single page from a Google Slides presentation.'),
  }),
};
