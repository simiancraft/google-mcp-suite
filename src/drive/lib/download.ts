import { PassThrough, type Readable } from 'node:stream';
import type { drive_v3 } from '@googleapis/drive';
import type { OAuth2Client } from 'google-auth-library';
import { errorMessage } from '../../lib/utils/error.js';
import type { DownloadOperation } from '../entities/DownloadOperation.js';
import type { SavedFile } from '../entities/SavedFile.js';
import { saveContent, savePath } from './save.js';

/**
 * The long-running download (the COVERAGE.md local file destinations
 * section): `files.download` starts an Operation, `operations.get` reads it
 * again, and a finished one names a download URI. Both methods settle the
 * Operation they receive the same way, here: a finished download is fetched
 * and written to the caller's `savePath` through `save.ts`, and anything
 * else is reported as it stands, with nothing written.
 */

/** The `savePath` of the two download methods: written only by a finished operation. */
export const downloadSavePath = savePath.describe(
  `${savePath.description} Nothing is written while the operation is still in progress, ` +
    'or when it failed.',
);

/**
 * The hosts a download URI may name. The request for the content carries the
 * account's token, so it goes only to the Google domains Drive has been seen
 * to name: `www.googleapis.com` for a blob, `docs.google.com` for a Google
 * Workspace document, and `docs.usercontent.google.com` for Google Vids.
 */
const GOOGLE_HOST = /(?:^|\.)(?:google|googleapis)\.com$/;

/** What the content is recorded as when the answer names no type (RFC 9110, section 8.3). */
const UNNAMED_TYPE = 'application/octet-stream';

/** The account's request transport, which signs the request for the content. */
type Transport = Pick<OAuth2Client, 'request'>;

/**
 * The state of a download Operation, as the caller sees it. One still in
 * progress, or one that failed, is reported and nothing is written. A
 * finished one has its content streamed to `destination` (a
 * `saveDestination` result) first, and the receipt is part of the result
 * only once the whole content is there.
 *
 * A finished download whose content cannot be saved throws, and the error
 * names the operation: the caller who started it has no other way to learn
 * the name, and reading the operation again repeats the save. The error
 * never names the download URI: a failure of the transport is reported in
 * this module's words, with no more of the transport's than its error code.
 */
export async function settleDownload(
  drive: drive_v3.Drive,
  operation: drive_v3.Schema$Operation,
  destination: string,
): Promise<DownloadOperation> {
  // Drive leaves `done` out of an operation still in progress.
  const state = { name: operation.name ?? '', done: operation.done === true };
  if (!state.done) return state;
  if (operation.error) {
    const { code, message } = operation.error;
    return { ...state, error: { code: code ?? undefined, message: message ?? undefined } };
  }
  try {
    return { ...state, file: await saveDownload(drive, contentUri(operation), destination) };
  } catch (error) {
    throw new Error(
      `Operation ${state.name} is done, but its content was not saved; ` +
        `get_operation with that name tries again. ${errorMessage(error)}`,
      { cause: error },
    );
  }
}

/** The download URI of a finished operation, refused unless it is an HTTPS address at Google. */
function contentUri(operation: drive_v3.Schema$Operation): string {
  const uri: unknown = operation.response?.['downloadUri'];
  const url = typeof uri === 'string' && URL.canParse(uri) ? new URL(uri) : undefined;
  if (url?.protocol !== 'https:' || !GOOGLE_HOST.test(url.hostname)) {
    throw new Error('Drive reported no usable download URI.');
  }
  return url.href;
}

/**
 * Fetch the content at `uri` as the account and stream it to `destination`.
 * The receipt's MIME type is the one the answer declares, without its
 * parameters. No suite cap applies: the bytes never enter a JSON string.
 */
async function saveDownload(
  drive: drive_v3.Drive,
  uri: string,
  destination: string,
): Promise<SavedFile> {
  const response = await transportOf(drive)
    .request<Readable>({ url: uri, responseType: 'stream', validateStatus: () => true })
    .catch((error: unknown) => {
      throw new Error(
        `The request for the content failed before Drive answered${failureCode(error)}.`,
        { cause: error },
      );
    });
  if (response.status !== 200) {
    response.data.destroy();
    throw new Error(`Drive answered the request for the content with HTTP ${response.status}.`);
  }
  const declared = response.headers.get('content-type')?.split(';', 1)[0]?.trim();
  return saveContent(destination, transferOf(response.data), declared || UNNAMED_TYPE);
}

/**
 * `source` as a stream that fails in this module's words when the transfer
 * itself fails. A failure of the write still reaches `saveContent` as it is,
 * and closing the result closes `source`.
 */
function transferOf(source: Readable): Readable {
  const content = new PassThrough();
  source.once('error', (error: unknown) => {
    content.destroy(
      new Error(`the transfer from Drive stopped before the content ended${failureCode(error)}`, {
        cause: error,
      }),
    );
  });
  content.once('close', () => source.destroy());
  return source.pipe(content);
}

/**
 * The error code of a transport failure (`ECONNRESET`, `ENOTFOUND`,
 * `TimeoutError`), in parentheses, when it is a bare word. It is all a
 * caller is told of the transport's own account: the message can quote the
 * address the request went to, and a download URI is never shown.
 */
function failureCode(error: unknown): string {
  const code: unknown = error instanceof Error && 'code' in error ? error.code : undefined;
  return typeof code === 'string' && /^\w{1,40}$/.test(code) ? ` (${code})` : '';
}

/** The client's own auth transport: no generated method requests a download URI. */
function transportOf(drive: drive_v3.Drive): Transport {
  const auth = drive.context._options.auth;
  if (auth === undefined || typeof auth === 'string') {
    throw new Error('Downloads need a Drive client authorized for an account.');
  }
  return auth;
}
