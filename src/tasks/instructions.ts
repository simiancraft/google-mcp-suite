import {
  identityInstructions,
  untrustedContentInstructions,
  vocabularyInstructions,
} from '../lib/instructions.js';

export const instructions =
  identityInstructions('Google account') +
  vocabularyInstructions() +
  untrustedContentInstructions() +
  'Use list_task_lists to find REST IDs. Google’s hosted MCP IDs are incompatible.';
