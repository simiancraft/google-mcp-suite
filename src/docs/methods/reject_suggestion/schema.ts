import { BatchUpdateReceipt } from '../../entities/BatchUpdateReceipt.js';
import { SuggestionTarget } from '../../entities/SuggestionTarget.js';

export const schema = {
  input: SuggestionTarget,
  output: BatchUpdateReceipt,
};
