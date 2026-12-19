import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * `files.export` with the exported bytes written to a local file. REST
 * returns them as the response body; `savePath` and the `SavedFile` receipt
 * are a suite extension (issue #38; see COVERAGE.md). Classified as a read,
 * as Gmail's `download_attachment` is: it changes nothing in Drive.
 */
export const export_file = driveOperation({
  description:
    'Export a Google Workspace document to the requested MIME type and write the exported ' +
    'bytes to a file on this server, by absolute path. Returns the saved path, MIME type, and ' +
    'size; the content never crosses the MCP wire. The file appears at savePath only once the ' +
    'whole export is written, and a failed export leaves savePath as it was. Drive limits ' +
    'exported content to 10 MB. For inline content, use read_file_content or ' +
    'download_file_content.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/files/export',
  schema,
  handler,
});
