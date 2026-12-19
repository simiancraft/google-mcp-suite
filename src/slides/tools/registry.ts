import type { slides_v1 } from '@googleapis/slides';
import type { AnyOperation } from '../../lib/operation.js';
import { read_presentation } from './read_presentation/index.js';
import { read_slide_page } from './read_slide_page/index.js';
import { read_slide_page_thumbnail } from './read_slide_page_thumbnail/index.js';
import { update_presentation } from './update_presentation/index.js';

export const tools = {
  read_presentation,
  read_slide_page,
  read_slide_page_thumbnail,
  update_presentation,
} satisfies Record<string, AnyOperation<slides_v1.Slides>>;
