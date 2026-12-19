import { expect, it } from 'bun:test';
import type { slides_v1 } from '@googleapis/slides';
import { handler } from './handler.js';
import { schema } from './schema.js';

const target = { presentationId: 'deck', pageId: 'slide-2' };
const thumbnail = { width: 1600, height: 900, contentUrl: 'https://example.test/thumbnail' };

async function read(options: object, response: slides_v1.Schema$Thumbnail, expected: object) {
  const calls: unknown[] = [];
  const getThumbnail = async (params: unknown) => {
    calls.push(params);
    return { data: response };
  };
  const slides = { presentations: { pages: { getThumbnail } } } as unknown as slides_v1.Slides;
  const result = await handler(slides, schema.input.parse({ ...target, ...options }));
  expect(calls).toStrictEqual([{ presentationId: 'deck', pageObjectId: 'slide-2', ...expected }]);
  return schema.output.parse(result);
}

const documented = { widthPx: 1600, heightPx: 900, contentUrl: 'https://example.test/thumbnail' };

it('reads a page thumbnail with no thumbnail query parameters by default', async () => {
  expect(await read({}, thumbnail, {})).toStrictEqual(documented);
});

it('sends no thumbnail query parameters for empty thumbnailProperties', async () => {
  expect(await read({ thumbnailProperties: {} }, thumbnail, {})).toStrictEqual(documented);
});

it('flattens supplied thumbnailProperties into the REST query parameters', async () => {
  const thumbnailProperties = { mimeType: 'PNG', thumbnailSize: 'WIDTH2000_PX' };
  expect(
    await read({ thumbnailProperties }, thumbnail, {
      'thumbnailProperties.mimeType': 'PNG',
      'thumbnailProperties.thumbnailSize': 'WIDTH2000_PX',
    }),
  ).toStrictEqual(documented);
});

it('sends only the supplied thumbnail property', async () => {
  expect(
    await read({ thumbnailProperties: { thumbnailSize: 'SMALL' } }, thumbnail, {
      'thumbnailProperties.thumbnailSize': 'SMALL',
    }),
  ).toStrictEqual(documented);
});

it('leaves fields absent when Google omits or nulls them', async () => {
  const result = await read({}, { width: null, contentUrl: null }, {});
  expect(JSON.parse(JSON.stringify(result))).toStrictEqual({});
});

it('accepts every published thumbnail size and mime type', () => {
  for (const thumbnailSize of ['LARGE', 'MEDIUM', 'SMALL', 'WIDTH2000_PX']) {
    const thumbnailProperties = { mimeType: 'PNG', thumbnailSize };
    expect(schema.input.safeParse({ ...target, thumbnailProperties }).success).toBe(true);
  }
});

it('rejects unknown and unspecified enum values', () => {
  for (const thumbnailProperties of [
    { thumbnailSize: 'HUGE' },
    { thumbnailSize: 'THUMBNAIL_SIZE_UNSPECIFIED' },
    { mimeType: 'JPEG' },
    { mimeType: 'MIME_TYPE_UNSPECIFIED' },
  ]) {
    expect(schema.input.safeParse({ ...target, thumbnailProperties }).success).toBe(false);
  }
});

it('rejects unknown keys at either depth and the REST pageObjectId', () => {
  for (const input of [
    { ...target, size: 'LARGE' },
    { ...target, thumbnailProperties: { size: 'LARGE' } },
    { presentationId: 'deck', pageObjectId: 'slide-2' },
  ]) {
    expect(schema.input.safeParse(input).success).toBe(false);
  }
});
