import type { AnyOperation } from '../../lib/operation.js';
import type { PhotosClient } from '../client.js';
import { create_picker_session } from './create_picker_session/index.js';
import { get_session } from './get_session/index.js';

export const methods = { create_picker_session, get_session } satisfies Record<
  string,
  AnyOperation<PhotosClient>
>;
