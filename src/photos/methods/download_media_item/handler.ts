import { constants } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import type { z } from 'zod';
import { permittedFilePath } from '../../../auth/files.js';
import { assertWithinCap, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import type { PhotosClient } from '../../client.js';
import type { schema } from './schema.js';

/**
 * The only host the media guide documents for a picked item's bytes. The
 * account's bearer is sent nowhere else, on the first request or after a
 * redirect.
 */
const MEDIA_HOSTS = new Set(['lh3.googleusercontent.com']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;
const CAP = { limit: MAX_DOWNLOAD_BYTES, subject: 'Media item', action: 'downloads' };

/** `writeFile`'s default flags (`'w'`), refusing a symlink at the path itself. */
const WRITE_NO_FOLLOW =
  constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW;

/**
 * A URL the account's bearer may be sent to: HTTPS on a documented media
 * host, default port, no userinfo. `base` resolves a relative redirect
 * target. The request is made to the parsed URL, never the raw string, so
 * the URL checked is the URL fetched. Errors name a host at most: a base URL
 * grants access to the media and stays out of messages.
 */
function mediaDestination(raw: string, base?: URL): URL {
  if (!URL.canParse(raw, base?.href))
    throw new Error('Media URL is refused: it is not a valid URL.');
  const url = new URL(raw, base);
  if (
    url.protocol !== 'https:' ||
    url.port !== '' ||
    url.username !== '' ||
    url.password !== '' ||
    !MEDIA_HOSTS.has(url.hostname)
  ) {
    throw new Error(
      `Media URL is refused (host "${url.hostname}"): account credentials are sent only to ` +
        `https://${[...MEDIA_HOSTS].join(', ')} on the default port, without userinfo.`,
    );
  }
  return url;
}

/**
 * What `responseType: 'stream'` yields. The client the suite builds sets no
 * fetch, so gaxios uses node-fetch, whose body is a Node stream; a client over
 * a web fetch yields a web stream, or null for an empty body.
 */
type MediaBody = Readable | ReadableStream<Uint8Array> | null;

/** Close a body that will not be read, releasing its connection. */
async function discard(body: MediaBody): Promise<void> {
  if (body === null) return;
  if ('destroy' in body) body.destroy();
  else await body.cancel();
}

/** 401 stays an error, so the client can refresh the access token and retry. */
const accepted = (status: number): boolean => status !== 401;

type MediaRequest = Parameters<PhotosClient['request']>[0];

const UNAUTHORIZED =
  "Google answered the media request with HTTP 401: the account's access token was not accepted.";

/**
 * gaxios reads the whole body of a status it rejects into the error's
 * message, before any cap applies. Close that body unread and give gaxios a
 * one-line stand-in to read: the error it raises still carries the status, so
 * the client refreshes the access token and retries, and a final failure
 * reports the stand-in instead of the body.
 */
const closeRejectedBody: NonNullable<MediaRequest['adapter']> = async (options, send) => {
  const res = await send(options);
  if (accepted(res.status)) return res;
  // With responseType 'stream' the data is the response's own body.
  await discard(res.body);
  return Object.assign(res, { data: Readable.from([UNAUTHORIZED]) });
};

/**
 * node-fetch words a failed connection as "request to <url> failed, reason:
 * ...", and that URL is the base URL plus its parameter. Its path is what
 * grants access to the media, so drop the path and keep the origin; every
 * other error passes through as thrown.
 */
function withoutRequestPath(error: unknown, url: URL): unknown {
  const path = `${url.pathname}${url.search}`;
  if (error instanceof Error && error.message.includes(path)) {
    error.message = error.message.replaceAll(path, '');
  }
  return error;
}

/** The media guide's base URL parameter for this request, built from typed inputs only. */
function downloadParameter({ mediaItem, width, height }: z.infer<typeof schema.input>): string {
  if (mediaItem.type === undefined) {
    throw new Error('mediaItem.type must be PHOTO or VIDEO; a download mode is never inferred.');
  }
  // The input schema admits width and height only together.
  if (width !== undefined && height !== undefined) return `=w${width}-h${height}`;
  if (mediaItem.type === 'PHOTO') return '=d';
  const status = mediaItem.mediaFile?.mediaFileMetadata?.videoMetadata?.processingStatus;
  if (status !== 'READY') {
    throw new Error(
      `Video is not ready to download (processingStatus ${status ?? 'absent'}). ` +
        'List the picked media items again and download once it is READY.',
    );
  }
  return '=dv';
}

/**
 * GET the media with the account's bearer, following redirects by hand so
 * every target is checked before credentials reach it. The body is streamed
 * and counted: an oversize transfer stops at the cap instead of buffering.
 */
async function fetchMedia(client: PhotosClient, start: URL): Promise<Buffer> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await client
      .request<MediaBody>({
        method: 'GET',
        url: url.href,
        responseType: 'stream',
        redirect: 'manual',
        validateStatus: accepted,
        adapter: closeRejectedBody,
      })
      .catch((error: unknown) => {
        throw withoutRequestPath(error, url);
      });
    if (res.status === 200) {
      try {
        assertWithinCap(res.headers.get('content-length'), CAP);
      } catch (error) {
        await discard(res.data);
        throw error;
      }
      const body: AsyncIterable<Uint8Array> | Uint8Array[] = res.data ?? [];
      const chunks: Uint8Array[] = [];
      let size = 0;
      // Leaving the loop by a throw closes the stream, of either kind.
      for await (const chunk of body) {
        size += chunk.byteLength;
        assertWithinCap(size, CAP);
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, size);
    }
    await discard(res.data);
    if (!REDIRECT_STATUSES.has(res.status)) {
      throw new Error(
        `Google answered the media request with HTTP ${res.status}. A base URL lasts about ` +
          '60 minutes and can stop working sooner; if it has expired, list the picked media ' +
          'items again for a fresh one, or start a new selection once the session has expired.',
      );
    }
    const location = res.headers.get('location');
    if (location === null) throw new Error('Media request was redirected without a target.');
    url = mediaDestination(location, url);
  }
  throw new Error(`Media request was redirected more than ${MAX_REDIRECTS} times.`);
}

export async function handler(
  client: PhotosClient,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const parameter = downloadParameter(args);
  const baseUrl = args.mediaItem.mediaFile?.baseUrl;
  if (baseUrl === undefined) throw new Error('mediaItem.mediaFile.baseUrl is required.');
  const base = mediaDestination(baseUrl);
  // The parameter is appended to the path; behind a query or fragment it would not apply.
  // Compare the serialized URL: a bare trailing "?" or "#" leaves search and hash empty.
  if (base.href !== `${base.origin}${base.pathname}`) {
    throw new Error('Media URL is refused: a base URL carries no query or fragment.');
  }
  // Check the destination before calling Google: a refused path fails without
  // a network round trip. The resolved path is the one written and returned.
  const target = args.savePath === undefined ? undefined : await permittedFilePath(args.savePath);
  const bytes = await fetchMedia(client, new URL(`${base.href}${parameter}`));

  // Disk path: write the bytes and return the path instead of a large base64
  // string, so a caller can persist media without buffering it through the
  // conversation as text.
  if (target !== undefined) {
    await mkdir(dirname(target), { recursive: true });
    // O_NOFOLLOW: a symlink placed at the checked path after the check fails
    // the open instead of redirecting the write.
    const file = await open(target, WRITE_NO_FOLLOW);
    try {
      await file.writeFile(bytes);
    } finally {
      await file.close();
    }
    return { id: args.mediaItem.id, size: bytes.byteLength, path: target };
  }

  return { id: args.mediaItem.id, size: bytes.byteLength, data: bytes.toString('base64url') };
}
