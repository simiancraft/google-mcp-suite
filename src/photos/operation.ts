import type { z } from 'zod';
import { type Operation, operation } from '../lib/operation.js';
import type { PhotosClient } from './client.js';

export const photosOperation = <In extends z.ZodObject, Out extends z.ZodObject>(
  def: Operation<PhotosClient, In, Out>,
): Operation<PhotosClient, In, Out> => operation(def);
