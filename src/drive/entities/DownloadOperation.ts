import { z } from 'zod';
import { SavedFile } from './SavedFile.js';

/**
 * A long-running download: the Operation that `files.download` starts and
 * `operations.get` reads again. Drive prepares the content in the background;
 * `done` says whether it has finished, and a finished operation carries
 * either the content or an error.
 *
 * `file` is a suite extension (issue #38). REST's `response` names a download
 * URI for the content, which the JSON-only MCP wire cannot carry, so the
 * server fetches that URI itself, writes the bytes to the caller's
 * `savePath`, and returns the `SavedFile` receipt in the `response`'s place.
 * The URI is not returned: it answers only to the account's token, which the
 * server holds. `metadata` and the error's `details` are not projected.
 * @see https://developers.google.com/workspace/drive/api/guides/long-running-operations
 */
export const DownloadOperation = z.object({
  name: z
    .string()
    .describe(
      'The server-assigned name, which is only unique within the same service that originally ' +
        'returns it. Pass it to get_operation to read the operation again.',
    ),
  done: z
    .boolean()
    .describe(
      'If the value is `false`, it means the operation is still in progress. If `true`, the ' +
        'operation is completed, and either `error` or `file` is available.',
    ),
  error: z
    .object({
      code: z
        .number()
        .optional()
        .describe('The status code, which should be an enum value of google.rpc.Code.'),
      message: z
        .string()
        .optional()
        .describe('A developer-facing error message, which should be in English.'),
    })
    .optional()
    .describe(
      'The error result of the operation in case of failure or cancellation. No file was written.',
    ),
  file: SavedFile.optional().describe(
    'The receipt for the downloaded content, present only when the operation is done and the ' +
      'whole content is written to savePath.',
  ),
});
export type DownloadOperation = z.infer<typeof DownloadOperation>;
