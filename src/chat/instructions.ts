import {
  identityInstructions,
  untrustedContentInstructions,
  vocabularyInstructions,
} from '../lib/instructions.js';
import { capLabel, MAX_DOWNLOAD_BYTES } from '../lib/limits.js';
import { MAX_MEDIA_BYTES } from './lib/limits.js';

export const instructions =
  identityInstructions('Google account') +
  vocabularyInstructions() +
  untrustedContentInstructions() +
  'Use list_messages for one conversation and search_messages for indexed results. Search can omit muted spaces, blocked senders, private messages, and app messages. ' +
  `Attachment bytes move through upload_media and download_media: base64 in JSON up to ${capLabel(MAX_DOWNLOAD_BYTES)}, or a file on this server up to ${capLabel(MAX_MEDIA_BYTES)}. ` +
  "The path of upload_media and download_media's savePath never reach the suite's config " +
  'directory; when GOOGLE_MCP_FILES_DIR is set, they must be inside it.';
