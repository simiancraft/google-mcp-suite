import { sheetsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const rest_get_values = sheetsOperation({
  description:
    "Read a range of values from a spreadsheet as a 2D array, addressed in A1 notation; the REST read, with the major dimension and render options Google's get_values tool does not take.",
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/get',
  schema,
  handler,
});
