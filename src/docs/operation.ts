import type { docs_v1 } from '@googleapis/docs';
import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { type Operation, operation } from '../lib/operation.js';

export type DocsClient = docs_v1.Docs & Pick<drive_v3.Drive, 'comments'>;

/**
 * `operation()` bound to the Docs client. Every docs op's `index.ts` uses
 * this instead of the raw `operation()` so the handler's client extends
 * `docs_v1.Docs`: a handler that drops or mistypes its client annotation
 * fails here (the client can no longer silently infer `unknown` and slip into
 * the registry) rather than surfacing as a confusing `unknown` deep in the body.
 */
export const docsOperation = <
  Client extends docs_v1.Docs,
  In extends z.ZodObject,
  Out extends z.ZodObject,
>(
  def: Operation<Client, In, Out>,
): Operation<Client, In, Out> => operation(def);
