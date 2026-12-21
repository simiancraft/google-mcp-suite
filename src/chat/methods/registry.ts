import type { chat_v1 } from '@googleapis/chat';
import type { AnyOperation } from '../../lib/operation.js';
import { download_media } from './download_media/index.js';
import { upload_media } from './upload_media/index.js';

export const methods = { download_media, upload_media } satisfies Record<
  string,
  AnyOperation<chat_v1.Chat>
>;
