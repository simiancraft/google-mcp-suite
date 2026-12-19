import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * `files.download`: the long-running download. REST returns an Operation
 * whose `response` names a download URI; `savePath` and the `SavedFile`
 * receipt in its place are a suite extension (issue #38; see COVERAGE.md).
 * Classified as a read, as `export_file` is: it changes nothing in Drive,
 * and the operation it starts is a handle on that read which Drive discards.
 */
export const download_file = driveOperation({
  description:
    "Start a long-running download of a file's content and, once Drive has it ready, write " +
    'it to a file on this server, by absolute path. This is the way to get Google Vids ' +
    'video, blobs over the 25 MiB inline cap, and earlier revisions of Google Docs and ' +
    'Sheets. Returns the operation: its name, whether it is done, and, when done, either an ' +
    "error or the saved file's path, MIME type, and size; the content never crosses the MCP " +
    'wire. While done is false nothing is written: wait (Google suggests exponential ' +
    'backoff, such as 10 seconds), then call get_operation with the name. Operations are ' +
    'valid for 24 hours from the time of creation. For inline content within the cap, use ' +
    'read_file_content or download_file_content.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/files/download',
  schema,
  handler,
});
