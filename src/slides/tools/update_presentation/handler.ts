import type { slides_v1 } from '@googleapis/slides';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import type { schema } from './schema.js';

export async function handler(
  slides: slides_v1.Slides,
  { presentationId, requests, writeControl }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await slides.presentations.batchUpdate({
    presentationId,
    requestBody: { requests, ...(writeControl && { writeControl: forGoogle(writeControl) }) },
  });
  return { replies: (data.replies ?? []).map((reply) => ({ ...reply })) };
}
