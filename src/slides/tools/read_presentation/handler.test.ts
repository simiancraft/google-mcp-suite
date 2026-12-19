import { expect, it } from 'bun:test';
import type { slides_v1 } from '@googleapis/slides';
import { handler } from './handler.js';
import { schema } from './schema.js';

const target = { presentationId: 'deck' };
const data = { title: 'Deck', slides: [{ objectId: 'slide-2' }] };

async function read(options: object, response: Record<string, unknown>, expected: object) {
  const calls: unknown[] = [];
  const get = async (params: unknown) => {
    calls.push(params);
    return { data: response };
  };
  const slides = { presentations: { get } } as unknown as slides_v1.Slides;
  const result = await handler(slides, schema.input.parse({ ...target, ...options }));
  expect(calls).toStrictEqual([{ presentationId: 'deck', ...expected }]);
  expect(schema.output.parse(result)).toEqual({ content: response });
}

it('reads a Google Slides presentation without a mask or comments by default', async () => {
  await read({}, data, {});
});

it('preserves nested selections and requests comments when enabled', async () => {
  const fields = ['slides.pageElements(objectId,shape.text)', 'comments'];
  await read(
    { fields, commentsIncluded: true },
    { comments: [{ id: 'thread' }] },
    {
      fields: 'slides.pageElements(objectId,shape.text),comments',
      commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED',
    },
  );
});

it('omits empty masks and leaves comments off for explicit false', async () => {
  await read({ fields: [], commentsIncluded: false }, data, {});
});
