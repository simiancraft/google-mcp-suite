import type { slides_v1 } from '@googleapis/slides';
import type { AnyOperation } from '../../lib/operation.js';
import { create_presentation } from './create_presentation/index.js';

export const methods = { create_presentation } satisfies Record<
  string,
  AnyOperation<slides_v1.Slides>
>;
