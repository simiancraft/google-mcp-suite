import {
  identityInstructions,
  untrustedContentInstructions,
  vocabularyInstructions,
} from '../lib/instructions.js';

export const instructions =
  identityInstructions('Google account') +
  vocabularyInstructions({ restOnly: 'Photos Picker' }) +
  untrustedContentInstructions() +
  'Call create_picker_session once and have the user open pickerUri in the owning account’s browser outside an iframe. ' +
  'Pass id as sessionId to get_session. Follow pollingConfig.pollInterval and stop at mediaItemsSet true, timeoutIn (including 0s), or expireTime. ' +
  'Once mediaItemsSet is true, pass the same sessionId to list_picked_media_items and follow nextPageToken until it is absent, even after an empty page. ' +
  'Picker offers no search: the user’s selection is the only filter. ' +
  'Pass a picked media item to download_media_item while its baseUrl is fresh (about 60 minutes): omit width and height for the original, or give both for a scaled image. ' +
  'A new selection requires explicit session creation.';
