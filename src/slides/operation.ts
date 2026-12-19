import type { slides_v1 } from '@googleapis/slides';
import type { z } from 'zod';
import { type Operation, operation } from '../lib/operation.js';

export const slidesOperation = <In extends z.ZodObject, Out extends z.ZodObject>(
  def: Operation<slides_v1.Slides, In, Out>,
): Operation<slides_v1.Slides, In, Out> => operation(def);
