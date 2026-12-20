import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Destructive: cleared values are unrecoverable through the API. Formatting,
 * data validation, and the cells themselves are kept; only values go.
 */
export const rest_batch_clear_values = sheetsOperation({
  description:
    "Clear the values in multiple ranges in one call, irreversibly; formatting and data validation are kept. The REST clear, with the top-level clearedRanges result and the destructive and idempotent hints Google's batch_clear_values tool does not carry.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchClear',
  schema,
  handler,
});
