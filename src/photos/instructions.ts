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
  'A new selection requires explicit session creation.';
