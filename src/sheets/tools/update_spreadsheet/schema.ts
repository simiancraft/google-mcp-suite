import { z } from 'zod';
import { WriteControl } from '../../entities/WriteControl.js';

// A protobuf Struct crosses the MCP wire as a plain JSON object. A request
// item's one key names its kind and the reply's keys are the REST response's,
// so both stay open where every other input is strict; the handler forwards
// each request unchanged and Google validates it.
const struct = z.record(z.string(), z.unknown());

export const schema = {
  input: z.strictObject({
    spreadsheetId: z.string().describe('The ID of the spreadsheet to update.'),
    requests: z
      .array(struct)
      .describe(
        'A list of updates to apply to the spreadsheet. Each request should be a valid spreadsheets.batchUpdate Request object, using the schema documented in: https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request Requests will be applied in the order they are specified. If any request is not valid, no requests will be applied.',
      ),
    writeControl: WriteControl.optional().describe(
      'Provides control over how write requests are executed.',
    ),
  }),
  // Google's served output schema requires no member, so `content` is declared
  // optional to match it; the handler always returns it. Google's page adds
  // "plus a `status` field". REST returns none and the page gives it no type
  // or values, so it is omitted, not invented.
  output: z.object({
    content: struct
      .optional()
      .describe(
        'The spreadsheets.batchUpdate response, in the JSON format of the Sheets API: https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate#response-body Its replies map one to one with the requests, in order; a request with no reply leaves an empty object in its position.',
      ),
  }),
};
