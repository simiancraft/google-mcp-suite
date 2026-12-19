import {
  identityInstructions,
  untrustedContentInstructions,
  vocabularyInstructions,
} from '../lib/instructions.js';

export const instructions =
  identityInstructions('Google account') +
  vocabularyInstructions() +
  untrustedContentInstructions() +
  'Use list_messages for one conversation and search_messages for indexed results. Search can omit muted spaces, blocked senders, private messages, and app messages.';
