import type { AnyOperation } from '../../lib/operation.js';
import type { DocsClient } from '../operation.js';
import { read_doc } from './read_doc/index.js';

export const tools = { read_doc } satisfies Record<string, AnyOperation<DocsClient>>;
