import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * The range is where the API searches for an existing table, not where the
 * data lands: values are appended to the first row after that table.
 */
export const rest_append_values = sheetsOperation({
  description:
    "Append rows of values after the logical table found at a range; the range is searched for a table, and the data lands after its last row. The REST append, with the input, dimension, insertion, and response options Google's append_values tool does not take.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append',
  schema,
  handler,
});
