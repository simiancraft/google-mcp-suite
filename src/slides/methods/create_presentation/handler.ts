import type { slides_v1 } from '@googleapis/slides';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import type { schema } from './schema.js';

export async function handler(
  slides: slides_v1.Slides,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await slides.presentations.create({
    requestBody: forGoogle({ title: args.title, presentationId: args.presentationId }),
  });
  return { presentationId: data.presentationId ?? '', title: data.title ?? undefined };
}
