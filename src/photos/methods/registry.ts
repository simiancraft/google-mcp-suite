import type { AnyOperation } from '../../lib/operation.js';
import type { PhotosClient } from '../client.js';
import { create_picker_session } from './create_picker_session/index.js';
import { download_media_item } from './download_media_item/index.js';
import { get_session } from './get_session/index.js';
import { list_picked_media_items } from './list_picked_media_items/index.js';

export const methods = {
  create_picker_session,
  get_session,
  list_picked_media_items,
  download_media_item,
} satisfies Record<string, AnyOperation<PhotosClient>>;
