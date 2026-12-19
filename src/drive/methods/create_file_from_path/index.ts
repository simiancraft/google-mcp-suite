import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * `files.create` with resumable media read from a local path. The name
 * follows `copy_file_with_comments`: the toolset's `create_file` owns the
 * bare name and carries content inline, so this one is named for what it
 * adds. The path input is a suite extension (issue #38; see COVERAGE.md).
 */
export const create_file_from_path = driveOperation({
  description:
    'Create a file in Drive from a file on this server, by absolute path, with a resumable ' +
    'upload: the way to create files too large for create_file, whose content travels inline. ' +
    'The server streams the bytes from disk, so they never cross the MCP wire and the 25 MiB ' +
    'inline cap does not apply. The call returns when the whole file is uploaded and lasts as ' +
    'long as the transfer. An interrupted transfer continues from the last byte Drive ' +
    'acknowledged; if it cannot, or Drive ends the upload session, the call fails without ' +
    'reporting a file, and a new call starts a new upload from the first byte. The file is ' +
    'stored as uploaded, never converted to a Google Workspace type.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/files/create',
  schema,
  handler,
});
