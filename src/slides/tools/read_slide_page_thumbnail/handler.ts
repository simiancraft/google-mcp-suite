import type { slides_v1 } from '@googleapis/slides';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import type { schema } from './schema.js';

export async function handler(
  slides: slides_v1.Slides,
  { presentationId, pageId, thumbnailProperties }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await slides.presentations.pages.getThumbnail(
    forGoogle({
      presentationId,
      pageObjectId: pageId,
      'thumbnailProperties.mimeType': thumbnailProperties?.mimeType,
      'thumbnailProperties.thumbnailSize': thumbnailProperties?.thumbnailSize,
    }),
  );
  return {
    widthPx: data.width ?? undefined,
    heightPx: data.height ?? undefined,
    contentUrl: data.contentUrl ?? undefined,
  };
}
