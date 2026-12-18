import type { slides_v1 } from '@googleapis/slides';
import type { z } from 'zod';
import { readParams } from '../../lib/read.js';
import type { schema } from './schema.js';

export async function handler(
  slides: slides_v1.Slides,
  { pageId, ...args }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await slides.presentations.pages.get({
    ...readParams(args),
    pageObjectId: pageId,
  });
  return { content: { ...data } };
}
