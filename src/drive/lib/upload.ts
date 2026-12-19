import { constants } from 'node:fs';
import { type FileHandle, open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { drive_v3 } from '@googleapis/drive';
import type { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { permittedFilePath } from '../../auth/files.js';

/**
 * The upload boundary for file data that does not fit the content tools'
 * base64-in-JSON transfers (see `content.ts`): the caller names a file on
 * this server's disk, and the server sends its bytes to Drive through a
 * resumable upload session, so no file data crosses the MCP wire.
 */

/**
 * A local file to upload. A suite extension (issue #38): Drive's REST
 * reference takes file data as request media, which a JSON-only MCP wire
 * cannot carry, so the caller names a path this server reads instead, as
 * Gmail's `AttachmentFile` does.
 * @see https://developers.google.com/workspace/drive/api/guides/manage-uploads#resumable
 */
export const uploadPath = z
  .string()
  .min(1)
  .refine(isAbsolute, 'must be an absolute path')
  .describe(
    'Absolute filesystem path, as this server process sees it, of the file to upload. ' +
      'The server reads the bytes from disk in chunks; they never cross the MCP wire, so the ' +
      '25 MiB inline cap does not apply. ' +
      "Paths inside the suite's config directory are refused, and with GOOGLE_MCP_FILES_DIR set, " +
      'the path must be inside that directory. It must name a regular file.',
  );

/** Where `files.create` takes media, per the upload guide. */
export const FILES_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

/** Drive takes chunks in multiples of 256 KiB, except the one that completes the upload. */
const CHUNK_MULTIPLE = 256 * 1024;

/** 8 MiB per request: the most file data one upload holds in memory. */
const CHUNK_BYTES = 32 * CHUNK_MULTIPLE;

/**
 * Consecutive attempts that may pass without Drive acknowledging a new byte
 * before the upload fails. Waits double from `BACKOFF_MS` between them (1, 2,
 * 4, 8, and 16 seconds), so one call rides out about half a minute of outage.
 */
const MAX_STALLS = 6;
const BACKOFF_MS = 1000;

/**
 * Read-only, and without waiting: a blocking open of a FIFO does not return
 * until a writer connects, so the regular-file check would never run. The
 * flag changes nothing about reading a regular file. Where Node defines no
 * such flag, as on Windows, the open is as it was.
 */
const OPEN_FLAGS = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0);

/** One resumable upload: the session request, and the local file it sends. */
type ResumableUpload = {
  /** `POST` creates a file; `PATCH` on a file's upload URL replaces its content. */
  method: 'POST' | 'PATCH';
  url: string;
  /** Query parameters of the method; `uploadType=resumable` is added here. */
  params: Record<string, string | boolean>;
  /** The file resource sent as the session request's JSON body. */
  metadata: drive_v3.Schema$File;
  /** The file to send, as the caller named it; see `uploadPath`. */
  path: string;
  /** The MIME type of the file data; Drive assigns one when omitted. */
  mimeType?: string | undefined;
};

type Pacing = {
  /** Bytes per request. Against Drive, a multiple of 256 KiB; tests use small ones. */
  chunkBytes?: number;
  /** The wait between stalled attempts; tests replace it. */
  sleep?: (ms: number) => Promise<unknown>;
};

/** The account's request transport, which signs each request and answers every status. */
type Transport = Pick<OAuth2Client, 'request'>;

/**
 * Send a local file to Drive through a resumable upload session, and return
 * the file resource Drive answers the completed upload with.
 *
 * The file is opened only at the path `permittedFilePath` resolves (never
 * the suite's credentials; inside `GOOGLE_MCP_FILES_DIR` when set) and must
 * be a regular file; both are checked before Drive is contacted, and the open
 * does not wait for a FIFO's writer (see `OPEN_FLAGS`). Its bytes are read one
 * chunk at a time, so memory stays at one chunk whatever the file's size.
 *
 * The session lives inside this call. After each request the next chunk
 * starts at the byte Drive acknowledges, never at the byte sent. When a
 * request is interrupted or answered 5xx, Drive is asked how much it holds
 * and the upload continues from there; `MAX_STALLS` consecutive attempts
 * without a newly acknowledged byte fail the call. Any 4xx ends the session
 * (Drive answers 404 for one that expired), which also fails the call. A
 * failure throws; nothing is returned unless Drive reports the file complete.
 * One failure leaves the outcome open: when the request carrying the end of
 * the file got no answer and no later question did either, Drive may have
 * finished the file, and the error says so.
 * Drive keeps a session for one week, but its URI is neither returned nor
 * stored, so a failed call cannot be continued: the next call starts over.
 */
export async function resumableUpload(
  drive: drive_v3.Drive,
  upload: ResumableUpload,
  { chunkBytes = CHUNK_BYTES, sleep = delay }: Pacing = {},
): Promise<drive_v3.Schema$File> {
  const transport = transportOf(drive);
  const file = await open(await permittedFilePath(upload.path), OPEN_FLAGS);
  try {
    const stats = await file.stat();
    if (!stats.isFile()) {
      throw new Error(`Upload path ${upload.path} is not a regular file.`);
    }
    const session = await startSession(transport, upload, stats.size);
    return await sendFile(transport, session, file, stats.size, chunkBytes, sleep);
  } finally {
    await file.close();
  }
}

/** The client's own auth transport: the generated methods offer multipart media only. */
function transportOf(drive: drive_v3.Drive): Transport {
  const auth = drive.context._options.auth;
  if (auth === undefined || typeof auth === 'string') {
    throw new Error('Resumable uploads need a Drive client authorized for an account.');
  }
  return auth;
}

/** Start the session and return its URI, the `Location` of Drive's empty 200. */
async function startSession(
  transport: Transport,
  upload: ResumableUpload,
  size: number,
): Promise<string> {
  const response = await transport.request({
    method: upload.method,
    url: upload.url,
    params: { uploadType: 'resumable', ...upload.params },
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(size),
      ...(upload.mimeType === undefined ? {} : { 'X-Upload-Content-Type': upload.mimeType }),
    },
    data: JSON.stringify(upload.metadata),
    responseType: 'json',
    validateStatus: () => true,
  });
  if (response.status !== 200) {
    throw refusal('Drive did not start the upload', response);
  }
  // Every later request carries the account's token to this URI, so it must be Google's.
  const location = response.headers.get('location') ?? '';
  const uri = URL.canParse(location) ? new URL(location) : undefined;
  if (uri?.protocol !== 'https:' || !uri.hostname.endsWith('.googleapis.com')) {
    throw new Error('Drive started the upload without a usable session URI.');
  }
  return uri.href;
}

/** Send the file's chunks until Drive reports it complete; see `resumableUpload`. */
async function sendFile(
  transport: Transport,
  session: string,
  file: FileHandle,
  size: number,
  chunkBytes: number,
  sleep: (ms: number) => Promise<unknown>,
): Promise<drive_v3.Schema$File> {
  const buffer = Buffer.allocUnsafe(Math.min(chunkBytes, size));
  // The first byte Drive has not acknowledged, and whether that is its latest word.
  let offset = 0;
  let current = true;
  let stalls = 0;
  // Whether a request since Drive's last 308 carried the end of the file: if its
  // answer was lost, Drive may hold a completed file this call never saw.
  let endSent = false;
  for (;;) {
    const asking = !current;
    const length = asking ? 0 : Math.min(chunkBytes, size - offset);
    if (offset + length === size) endSent = true;
    // With nothing to send (an empty file, or every byte acknowledged without a
    // completion), the same bodiless request asks Drive for its state.
    const response =
      length > 0
        ? await put(
            transport,
            session,
            `bytes ${offset}-${offset + length - 1}/${size}`,
            await readChunk(file, buffer, offset, length),
          )
        : await put(transport, session, `bytes */${size}`);
    if (response === undefined || response.status >= 500) {
      current = false;
    } else if (response.status === 200 || response.status === 201) {
      return response.data;
    } else if (response.status === 308) {
      const next = acknowledged(response.headers.get('range'), size);
      const advanced = next > offset;
      offset = next;
      current = true;
      endSent = false;
      if (advanced) stalls = 0;
      // An answer to the question is not a stall of its own: the interruption counted.
      if (advanced || asking) continue;
    } else {
      throw refusal('The upload did not complete: Drive ended the session', response);
    }
    stalls += 1;
    if (stalls >= MAX_STALLS) {
      throw new Error(
        `The upload was not confirmed complete: ${MAX_STALLS} consecutive attempts got no new ` +
          `bytes acknowledged past byte ${offset} of ${size}. ` +
          (endSent
            ? 'The end of the file was sent, so Drive may hold the finished file; look for it ' +
              'before starting a new upload.'
            : 'Call again to start a new upload.'),
      );
    }
    await sleep(BACKOFF_MS * 2 ** (stalls - 1));
  }
}

/**
 * One request on the session: a chunk with its range, or, bodiless, the
 * question of how much Drive holds. Undefined when the request was
 * interrupted before any answer; an error that carries a response (a
 * refused token refresh) is not an interruption and propagates.
 */
async function put(transport: Transport, session: string, range: string, chunk?: Buffer) {
  try {
    return await transport.request<drive_v3.Schema$File>({
      method: 'PUT',
      url: session,
      headers: { 'Content-Range': range },
      ...(chunk === undefined ? {} : { data: chunk }),
      responseType: 'json',
      validateStatus: () => true,
    });
  } catch (error) {
    if ((error as { response?: unknown }).response !== undefined) throw error;
    return undefined;
  }
}

/** Fill `buffer` with `length` bytes from `position`; a file that ends early has changed. */
async function readChunk(
  file: FileHandle,
  buffer: Buffer,
  position: number,
  length: number,
): Promise<Buffer> {
  let filled = 0;
  while (filled < length) {
    const { bytesRead } = await file.read(buffer, filled, length - filled, position + filled);
    if (bytesRead === 0) {
      throw new Error(
        `The upload did not complete: the file ended at byte ${position + filled}, ` +
          'short of the size the upload started with. It changed during the upload.',
      );
    }
    filled += bytesRead;
  }
  return buffer.subarray(0, length);
}

/**
 * The first byte Drive has not received, from a 308's `Range` header
 * (`bytes=0-42` means byte 43 is next); no header means nothing was received.
 */
function acknowledged(range: string | null, size: number): number {
  if (range === null) return 0;
  const last = /^bytes=0-(\d+)$/.exec(range)?.[1];
  const next = last === undefined ? Number.NaN : Number(last) + 1;
  if (!(next <= size)) {
    throw new Error(
      `The upload did not complete: Drive acknowledged an unreadable range (${range}).`,
    );
  }
  return next;
}

/** An error for a status Drive answered, with the message of its error body when there is one. */
function refusal(what: string, response: { status: number; data: unknown }): Error {
  const message = (response.data as { error?: { message?: unknown } } | null)?.error?.message;
  return new Error(
    `${what} (HTTP ${response.status}${typeof message === 'string' ? `: ${message}` : ''}).`,
  );
}
