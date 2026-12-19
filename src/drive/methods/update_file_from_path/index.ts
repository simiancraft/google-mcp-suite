import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * `files.update` with resumable media read from a local path: the content
 * half of the page whose metadata half is `update_file`. Named as
 * `create_file_from_path` is; the path input is a suite extension (issue
 * #38; see COVERAGE.md).
 *
 * Destructive and not idempotent, as the toolset's `upload_file_revision`
 * page publishes for the same replacement: the bytes are overwritten, and
 * every call writes a new revision. Not idempotent also keeps the server
 * from replaying a transfer after a credential refresh.
 */
export const update_file_from_path = driveOperation({
  description:
    'Replace the content of an existing Drive blob with a file on this server, by absolute ' +
    'path, with a resumable upload: the way to replace content too large for ' +
    'upload_file_revision, whose content travels inline. The server streams the bytes from ' +
    'disk, so they never cross the MCP wire and the 25 MiB inline cap does not apply. The file ' +
    'keeps its ID, name, and location, and gains a new revision; Google Workspace files are ' +
    'refused, and nothing is converted. A given mimeType is sent as the content type of the ' +
    "new data, and Drive sets the file's MIME type from it: a different type such as text/csv " +
    "replaces the file's type. With mimeType omitted, or given as application/octet-stream, a " +
    'file of any other type keeps the type it has now, while a file whose type is ' +
    'application/octet-stream gets the type Drive detects from the new bytes when it ' +
    'recognizes them (seen for PNG, PDF, GIF, and HTML content) and stays ' +
    'application/octet-stream when it does not. The returned mimeType is the type the file ' +
    'has afterwards. ' +
    'The call returns when the whole file is uploaded and ' +
    'lasts as long as the transfer. An interrupted transfer continues from the last byte Drive ' +
    'acknowledged; if it cannot, or Drive ends the upload session, the call fails, and a new ' +
    'call starts a new upload from the first byte. Other metadata changes are update_file.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/files/update',
  schema,
  handler,
});
