import { driveOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * `operations.get`, for the one kind of operation Drive v3 starts: the
 * `files.download` download. REST returns an Operation whose `response`
 * names a download URI; `savePath` and the `SavedFile` receipt in its place
 * are a suite extension (issue #38; see COVERAGE.md). A read: it changes
 * nothing in Drive, and repeating it replaces the same local file.
 */
export const get_operation = driveOperation({
  description:
    'Get the latest state of a long-running download that download_file started, by ' +
    'operation name, and, when the operation is done, write its content to a file on this ' +
    'server, by absolute path. Returns the operation: its name, whether it is done, and, ' +
    "when done, either an error or the saved file's path, MIME type, and size. While done " +
    'is false nothing is written: wait (Google suggests exponential backoff, such as 10 ' +
    'seconds) and call again. Only the account that started an operation can read it. Drive ' +
    'may refuse to read an operation that has already completed (403) or has expired; start ' +
    'again with download_file.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/operations/get',
  schema,
  handler,
});
