import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { lstat, mkdtemp, readFile, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { OAuth2Client } from 'google-auth-library';
import { MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { fakeCredentials } from '../../../lib/testing/fake-credentials.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

// savePath is checked against the config directory; point it at a throwaway
// one so the check never stats a real ~/.google-mcp.
let restoreCredentials: () => void;
beforeAll(() => {
  restoreCredentials = fakeCredentials('me');
});
afterAll(() => restoreCredentials());

const BASE = 'https://lh3.googleusercontent.com/p/fixture';
// Not valid UTF-8, and base64url-distinct from base64 (0xfb 0xff encode as "-_").
const BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01, 0xfb, 0xff]);
const UNAUTHORIZED =
  "Google answered the media request with HTTP 401: the account's access token was not accepted.";
// One MiB of ASCII: an error body that would read as text, 40 MiB of it from flood().
const MIB_OF_TEXT = new Uint8Array(1024 * 1024).fill(0x41);

// The plan's synthetic picked item, as a listing returns it.
const plate = {
  id: 'plate-1',
  createTime: '2026-08-02T15:00:00Z',
  type: 'PHOTO',
  mediaFile: {
    filename: 'plate.jpg',
    mimeType: 'image/jpeg',
    baseUrl: BASE,
    mediaFileMetadata: { width: 4032, height: 3024, cameraMake: 'Example', cameraModel: 'Phone' },
  },
};
const video = (processingStatus?: string) => ({
  id: 'clip-1',
  type: 'VIDEO',
  mediaFile: { baseUrl: BASE, mediaFileMetadata: { videoMetadata: { fps: 30, processingStatus } } },
});
const withBaseUrl = (baseUrl: string) => ({
  ...plate,
  mediaFile: { ...plate.mediaFile, baseUrl },
});

type Call = { url: string; method: unknown; authorization: string | null; redirect: unknown };

/**
 * The real OAuth2 client over a fake fetch, so each test sees exactly which
 * URLs the account's bearer reached. Nothing here touches the network.
 */
function photos(respond: (call: Call, count: number) => Response = () => new Response(BYTES)) {
  const calls: Call[] = [];
  const client = new OAuth2Client({
    transporterOptions: {
      fetchImplementation: async (url, init) => {
        const call = {
          url: String(url),
          method: init?.method,
          authorization: new Headers(init?.headers).get('authorization'),
          redirect: init?.redirect,
        };
        calls.push(call);
        return respond(call, calls.length);
      },
    },
  });
  client.setCredentials({ access_token: 'fake-access' });
  return { client, calls };
}

const get = (url: string): Call => ({
  url,
  method: 'GET',
  authorization: 'Bearer fake-access',
  redirect: 'manual',
});
const redirect = (location: string, status = 302) =>
  new Response(null, { status, headers: { location } });
const download = (client: OAuth2Client, input: unknown) =>
  handler(client, schema.input.parse(input));

/**
 * A response as node-fetch returns it. The client the suite builds sets no
 * fetch, so gaxios uses node-fetch, whose body is a Node stream on every
 * status: it has destroy() and no cancel().
 */
const nodeResponse = (body: Readable, init?: ResponseInit): Response =>
  Object.defineProperty(new Response(null, init), 'body', { value: body });
/**
 * A Node stream body of 40 chunks, counting the chunks read from it. It ends,
 * so a handler that stopped counting bytes would return instead of hanging.
 */
function flood(chunk: Uint8Array) {
  const body = Object.assign(
    new Readable({
      read() {
        body.reads += 1;
        this.push(body.reads > 40 ? null : chunk);
      },
    }),
    { reads: 0 },
  );
  return body;
}

describe('download_media_item', () => {
  it('fetches the original photo with =d and returns its bytes base64url-encoded', async () => {
    const { client, calls } = photos();
    const result = schema.output.parse(await download(client, { mediaItem: plate }));
    expect(calls).toStrictEqual([get(`${BASE}=d`)]);
    expect(result).toStrictEqual({ id: 'plate-1', size: BYTES.byteLength, data: '_9j_4AAB-_8' });
    expect(Buffer.from(result.data ?? '', 'base64url').equals(Buffer.from(BYTES))).toBe(true);
  });

  it('fetches a scaled image with =wNNN-hNNN', async () => {
    const { client, calls } = photos();
    const result = await download(client, { mediaItem: plate, width: 1200, height: 900 });
    expect(calls).toStrictEqual([get(`${BASE}=w1200-h900`)]);
    expect(result.size).toBe(BYTES.byteLength);
  });

  it('fetches a READY video with =dv, and a video thumbnail with width and height', async () => {
    const { client, calls } = photos();
    await download(client, { mediaItem: video('READY') });
    await download(client, { mediaItem: video('PROCESSING'), width: 320, height: 180 });
    expect(calls).toStrictEqual([get(`${BASE}=dv`), get(`${BASE}=w320-h180`)]);
  });

  it('refuses a video that is not READY, and an item without a type or base URL, before any request', async () => {
    const { client, calls } = photos();
    await expect(download(client, { mediaItem: video('PROCESSING') })).rejects.toThrow(
      'processingStatus PROCESSING',
    );
    await expect(download(client, { mediaItem: video() })).rejects.toThrow(
      'processingStatus absent',
    );
    const { type: _type, ...untyped } = plate;
    await expect(download(client, { mediaItem: untyped })).rejects.toThrow('never inferred');
    await expect(download(client, { mediaItem: { id: 'plate-1', type: 'PHOTO' } })).rejects.toThrow(
      'baseUrl is required',
    );
    expect(calls).toEqual([]);
  });

  it('admits width and height only together, in range, and rejects unknown keys at any depth', () => {
    const rejected = [
      { mediaItem: plate, width: 1200 },
      { mediaItem: plate, height: 900 },
      { mediaItem: plate, width: 0, height: 900 },
      { mediaItem: plate, width: 1200, height: 16384 },
      { mediaItem: plate, width: 1200.5, height: 900 },
      { mediaItem: plate, crop: true },
      { mediaItem: { ...plate, type: 'TYPE_UNSPECIFIED' } },
      { mediaItem: { ...plate, mediaFile: { ...plate.mediaFile, url: BASE } } },
      { mediaItem: plate, savePath: 'relative/plate.jpg' },
    ];
    for (const input of rejected) expect(schema.input.safeParse(input).success).toBe(false);
    expect(schema.input.safeParse({ mediaItem: plate, width: 1, height: 16383 }).success).toBe(
      true,
    );
  });

  it('sends credentials to no destination but the documented media host', async () => {
    const { client, calls } = photos();
    const refused = [
      'http://lh3.googleusercontent.com/p/fixture',
      'https://lh3.googleusercontent.com.evil.example/p/fixture',
      'https://evil.example/lh3.googleusercontent.com/p/fixture',
      'https://lh3.googleusercontent.com@evil.example/p/fixture',
      'https://user:secret@lh3.googleusercontent.com/p/fixture',
      'https://lh3.googleusercontent.com:8443/p/fixture',
      'https://lh4.googleusercontent.com/p/fixture',
      'https://photos.google.com/photo/fixture',
      'https://lh3.googleusercontent.com/p/fixture?next=1',
      'https://lh3.googleusercontent.com/p/fixture#frag',
      'https://lh3.googleusercontent.com/p/fixture?',
      'https://lh3.googleusercontent.com/p/fixture#',
    ];
    for (const baseUrl of refused) {
      const failure = await download(client, { mediaItem: withBaseUrl(baseUrl) }).catch(
        (error: Error) => error.message,
      );
      expect(failure).toStartWith('Media URL is refused');
      expect(failure).not.toContain('fixture');
      expect(failure).not.toContain('secret');
    }
    expect(calls).toEqual([]);
  });

  it('follows a redirect that stays on the media host, checking the target first', async () => {
    const { client, calls } = photos((_, count) =>
      count === 1 ? redirect('/p/moved=d') : new Response(BYTES),
    );
    const result = await download(client, { mediaItem: plate });
    expect(calls).toStrictEqual([
      get(`${BASE}=d`),
      get('https://lh3.googleusercontent.com/p/moved=d'),
    ]);
    expect(result.data).toBe('_9j_4AAB-_8');
  });

  it('refuses a redirect that leaves the media host without forwarding credentials', async () => {
    const targets = [
      'https://evil.example/p/moved',
      'https://video-downloads.googleusercontent.com/moved',
      'http://lh3.googleusercontent.com/p/moved',
      'https://lh3.googleusercontent.com:8443/p/moved',
      'https://user:secret@lh3.googleusercontent.com/p/moved',
      'https://user@lh3.googleusercontent.com/p/moved',
      '//evil.example/p/moved',
      'https://[not-a-host/p/moved',
    ];
    for (const target of targets) {
      const { client, calls } = photos(() => redirect(target));
      const failure = await download(client, { mediaItem: plate }).catch(
        (error: Error) => error.message,
      );
      expect(failure).toStartWith('Media URL is refused');
      expect(failure).not.toContain('moved');
      expect(failure).not.toContain('secret');
      expect(calls).toStrictEqual([get(`${BASE}=d`)]);
    }
  });

  it('stops after five redirects, and at a redirect without a target', async () => {
    const looping = photos(() => redirect('/p/fixture=d', 307));
    await expect(download(looping.client, { mediaItem: plate })).rejects.toThrow(
      'redirected more than 5 times',
    );
    expect(looping.calls).toHaveLength(6);
    const aimless = photos(() => new Response(null, { status: 302 }));
    await expect(download(aimless.client, { mediaItem: plate })).rejects.toThrow(
      'redirected without a target',
    );
    expect(aimless.calls).toHaveLength(1);
  });

  it('reports an expired base URL with its status and the way to a fresh one, not the URL', async () => {
    for (const status of [403, 404]) {
      const { client, calls } = photos(() => new Response('expired', { status }));
      const failure = await download(client, { mediaItem: plate }).catch(
        (error: Error) => error.message,
      );
      expect(failure).toContain(`HTTP ${status}`);
      expect(failure).toContain('60 minutes');
      expect(failure).toContain('list the picked media items again');
      expect(failure).not.toContain('fixture');
      expect(calls).toHaveLength(1);
    }
  });

  it('leaves a 401 to the OAuth client, which refreshes the access token and retries', async () => {
    const { client, calls } = photos((call, count) => {
      if (count === 1) return new Response('unauthorized', { status: 401 });
      if (call.method === 'POST') return Response.json({ access_token: 'fresh', expires_in: 3600 });
      return new Response(BYTES);
    });
    client.setCredentials({ access_token: 'fake-access', refresh_token: 'fake-refresh' });
    const result = await download(client, { mediaItem: plate });
    expect(result.data).toBe('_9j_4AAB-_8');
    expect(calls).toStrictEqual([
      get(`${BASE}=d`),
      {
        url: 'https://oauth2.googleapis.com/token',
        method: 'POST',
        authorization: null,
        redirect: undefined,
      },
      { ...get(`${BASE}=d`), authorization: 'Bearer fresh' },
    ]);
  });

  it('closes the body of a 401 unread and reports the failure in a short message', async () => {
    let pulled = 0;
    let cancelled = false;
    // 40 MiB, then the end: a client that buffered the body would fail here, not hang.
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 40) controller.close();
        else controller.enqueue(MIB_OF_TEXT);
      },
      cancel() {
        cancelled = true;
      },
    });
    const { client, calls } = photos(() => new Response(body, { status: 401 }));
    await expect(download(client, { mediaItem: plate })).rejects.toThrow(new Error(UNAUTHORIZED));
    expect(calls).toStrictEqual([get(`${BASE}=d`)]);
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThanOrEqual(1);
  });

  it('refreshes and retries after a 401 that carries no body', async () => {
    const { client, calls } = photos((call, count) => {
      if (count === 1) return new Response(null, { status: 401 });
      if (call.method === 'POST') return Response.json({ access_token: 'fresh', expires_in: 3600 });
      return new Response(BYTES);
    });
    client.setCredentials({ access_token: 'fake-access', refresh_token: 'fake-refresh' });
    const result = await download(client, { mediaItem: plate });
    expect(result.data).toBe('_9j_4AAB-_8');
    expect(calls).toHaveLength(3);
  });

  it('refuses a declared size over the 25 MiB ceiling without reading the body', async () => {
    let pulled = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(BYTES);
      },
      cancel() {
        cancelled = true;
      },
    });
    const { client } = photos(
      () => new Response(body, { headers: { 'content-length': String(MAX_DOWNLOAD_BYTES + 1) } }),
    );
    await expect(download(client, { mediaItem: plate })).rejects.toThrow(
      'Media item is 26214401 bytes; this server caps downloads at 26214400 bytes (25 MiB).',
    );
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThanOrEqual(1);
  });

  it('stops an undeclared transfer at the ceiling and writes nothing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dl-media-cap-'));
    const dest = join(dir, 'big.bin');
    const mib = new Uint8Array(1024 * 1024);
    let pulled = 0;
    let cancelled = false;
    // 40 MiB, then the end: a handler that stopped counting would return, not hang.
    const body = () =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += 1;
          if (pulled > 40) controller.close();
          else controller.enqueue(mib);
        },
        cancel() {
          cancelled = true;
        },
      });
    const { client } = photos(() => new Response(body()));
    try {
      await expect(download(client, { mediaItem: plate, savePath: dest })).rejects.toThrow(
        'caps downloads at 26214400 bytes (25 MiB)',
      );
      expect(cancelled).toBe(true);
      // 26 chunks cross the ceiling; the stream is never drained past it.
      expect(pulled).toBeLessThan(30);
      await expect(lstat(dest)).rejects.toThrow(/ENOENT/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('accepts a transfer of exactly the ceiling', async () => {
    const { client } = photos(() => new Response(new Uint8Array(MAX_DOWNLOAD_BYTES)));
    const result = await download(client, { mediaItem: plate });
    expect(result.size).toBe(MAX_DOWNLOAD_BYTES);
  });

  it('writes the same bytes to savePath, creates parent dirs, and omits data', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dl-media-'));
    const dest = join(dir, 'nested', 'plate.jpg');
    try {
      const inline = await download(photos().client, { mediaItem: plate });
      const { client, calls } = photos();
      const result = await download(client, { mediaItem: plate, savePath: dest });
      expect(calls).toStrictEqual([get(`${BASE}=d`)]);
      expect(schema.output.parse(result)).toStrictEqual({
        id: 'plate-1',
        size: BYTES.byteLength,
        path: await realpath(dest),
      });
      expect('data' in result).toBe(false);
      const written = await readFile(dest);
      expect(written.equals(Buffer.from(BYTES))).toBe(true);
      expect(written.toString('base64url')).toBe(inline.data ?? '');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses a savePath inside the config directory without calling Google', async () => {
    const { client, calls } = photos();
    const token = join(process.env['GOOGLE_MCP_DIR'] ?? '', 'tokens', 'me.json');
    await expect(download(client, { mediaItem: plate, savePath: token })).rejects.toThrow(
      /is refused: file paths may not reach the suite's credentials/,
    );
    expect(calls).toEqual([]);
    expect(await readFile(token, 'utf8')).toContain('fake-refresh');
  });

  it('fails rather than write through a symlink placed at the checked path after the check', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dl-media-swap-'));
    const dest = join(dir, 'out.bin');
    const elsewhere = join(dir, 'elsewhere.bin');
    // The fake transfer runs after the check and before the write.
    let swapped: Promise<void> | undefined;
    const { client } = photos(() => {
      swapped = symlink(elsewhere, dest);
      return new Response(BYTES);
    });
    try {
      await expect(download(client, { mediaItem: plate, savePath: dest })).rejects.toThrow(/ELOOP/);
      await swapped;
      await expect(lstat(elsewhere)).rejects.toThrow(/ENOENT/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  describe('over a Node stream body, as the default transport returns it', () => {
    it('follows a redirect that stays on the media host', async () => {
      const first = Readable.from([]);
      const { client, calls } = photos((_, count) =>
        count === 1
          ? nodeResponse(first, { status: 302, headers: { location: '/p/moved=d' } })
          : nodeResponse(Readable.from([BYTES.subarray(0, 3), BYTES.subarray(3)])),
      );
      const result = schema.output.parse(await download(client, { mediaItem: plate }));
      expect(calls).toStrictEqual([
        get(`${BASE}=d`),
        get('https://lh3.googleusercontent.com/p/moved=d'),
      ]);
      expect(result).toStrictEqual({ id: 'plate-1', size: BYTES.byteLength, data: '_9j_4AAB-_8' });
      expect(first.destroyed).toBe(true);
    });

    it('refuses a redirect that leaves the media host without forwarding credentials', async () => {
      const body = Readable.from([]);
      const { client, calls } = photos(() =>
        nodeResponse(body, { status: 302, headers: { location: 'https://evil.example/p/moved' } }),
      );
      await expect(download(client, { mediaItem: plate })).rejects.toThrow(
        'Media URL is refused (host "evil.example")',
      );
      expect(calls).toStrictEqual([get(`${BASE}=d`)]);
      expect(body.destroyed).toBe(true);
    });

    it('reports an expired base URL and closes the unread body', async () => {
      const body = flood(BYTES);
      const { client, calls } = photos(() => nodeResponse(body, { status: 403 }));
      const failure = await download(client, { mediaItem: plate }).catch(
        (error: Error) => error.message,
      );
      expect(failure).toContain('HTTP 403');
      expect(failure).toContain('60 minutes');
      expect(failure).not.toContain('fixture');
      expect(calls).toHaveLength(1);
      expect(body.destroyed).toBe(true);
      expect(body.reads).toBe(0);
    });

    it('closes an oversize 401 body unread, with and without a declared length', async () => {
      const declared = { 'content-length': String(40 * MIB_OF_TEXT.byteLength) };
      for (const headers of [declared, {}]) {
        const body = flood(MIB_OF_TEXT);
        const { client, calls } = photos(() => nodeResponse(body, { status: 401, headers }));
        // No refresh token: the client has nothing to retry with, so the 401 is final.
        await expect(download(client, { mediaItem: plate })).rejects.toThrow(
          new Error(UNAUTHORIZED),
        );
        expect(calls).toStrictEqual([get(`${BASE}=d`)]);
        expect(body.destroyed).toBe(true);
        expect(body.reads).toBe(0);
      }
    });

    it('refreshes the access token and retries after an oversize 401, leaving its body unread', async () => {
      const body = flood(MIB_OF_TEXT);
      const { client, calls } = photos((call, count) => {
        if (count === 1) return nodeResponse(body, { status: 401 });
        if (call.method === 'POST')
          return Response.json({ access_token: 'fresh', expires_in: 3600 });
        return nodeResponse(Readable.from([BYTES]));
      });
      client.setCredentials({ access_token: 'fake-access', refresh_token: 'fake-refresh' });
      const result = schema.output.parse(await download(client, { mediaItem: plate }));
      expect(result).toStrictEqual({ id: 'plate-1', size: BYTES.byteLength, data: '_9j_4AAB-_8' });
      expect(calls).toStrictEqual([
        get(`${BASE}=d`),
        {
          url: 'https://oauth2.googleapis.com/token',
          method: 'POST',
          authorization: null,
          redirect: undefined,
        },
        { ...get(`${BASE}=d`), authorization: 'Bearer fresh' },
      ]);
      expect(body.destroyed).toBe(true);
      expect(body.reads).toBe(0);
    });

    it('refuses a declared size over the ceiling and closes the unread body', async () => {
      const body = flood(BYTES);
      const { client } = photos(() =>
        nodeResponse(body, { headers: { 'content-length': String(MAX_DOWNLOAD_BYTES + 1) } }),
      );
      await expect(download(client, { mediaItem: plate })).rejects.toThrow(
        'Media item is 26214401 bytes; this server caps downloads at 26214400 bytes (25 MiB).',
      );
      expect(body.destroyed).toBe(true);
      expect(body.reads).toBe(0);
    });

    it('stops an undeclared transfer at the ceiling and closes the body', async () => {
      const body = flood(new Uint8Array(1024 * 1024));
      const { client } = photos(() => nodeResponse(body));
      await expect(download(client, { mediaItem: plate })).rejects.toThrow(
        'caps downloads at 26214400 bytes (25 MiB)',
      );
      expect(body.destroyed).toBe(true);
      // 26 chunks cross the ceiling; the stream's own buffer reads a few ahead.
      expect(body.reads).toBeLessThan(40);
    });
  });

  it('keeps the request path out of a transport failure, on the first request and after a redirect', async () => {
    // node-fetch's wording for a request that never got an answer.
    const refuse = (call: Call): never => {
      throw new Error(`request to ${call.url} failed, reason: connect ECONNREFUSED 192.0.2.1:443`);
    };
    const expected =
      'request to https://lh3.googleusercontent.com failed, reason: connect ECONNREFUSED 192.0.2.1:443';
    const direct = photos(refuse);
    await expect(download(direct.client, { mediaItem: plate })).rejects.toThrow(
      new Error(expected),
    );
    expect(direct.calls).toStrictEqual([get(`${BASE}=d`)]);
    const moved = photos((call, count) =>
      count === 1 ? redirect('/p/moved=d?signature=abc') : refuse(call),
    );
    await expect(download(moved.client, { mediaItem: plate })).rejects.toThrow(new Error(expected));
    expect(moved.calls).toStrictEqual([
      get(`${BASE}=d`),
      get('https://lh3.googleusercontent.com/p/moved=d?signature=abc'),
    ]);
  });
});
