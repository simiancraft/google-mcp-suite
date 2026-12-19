import { describe, expect, it } from 'bun:test';
import type { slides_v1 } from '@googleapis/slides';
import { handler } from './handler.js';
import { schema } from './schema.js';

type Params = slides_v1.Params$Resource$Presentations$Create;

function fakeSlides(calls: Params[], data: slides_v1.Schema$Presentation): slides_v1.Slides {
  return {
    presentations: {
      create: async (params: Params) => {
        calls.push(params);
        return { data };
      },
    },
  } as unknown as slides_v1.Slides;
}

describe('create_presentation', () => {
  it('creates a blank presentation with only the title and returns its identity', async () => {
    const calls: Params[] = [];
    const result = await handler(
      fakeSlides(calls, {
        presentationId: 'NEW1',
        title: 'Quarterly review',
        revisionId: 'rev-1',
        slides: [{ objectId: 'p' }],
      }),
      schema.input.parse({ title: 'Quarterly review' }),
    );
    expect(calls).toStrictEqual([{ requestBody: { title: 'Quarterly review' } }]);
    expect(schema.output.parse(result)).toStrictEqual({
      presentationId: 'NEW1',
      title: 'Quarterly review',
    });
  });

  it('passes a caller-chosen presentationId through as the new ID', async () => {
    const calls: Params[] = [];
    const result = await handler(
      fakeSlides(calls, { presentationId: 'chosen-id', title: 'Deck' }),
      schema.input.parse({ title: 'Deck', presentationId: 'chosen-id' }),
    );
    expect(calls).toStrictEqual([{ requestBody: { title: 'Deck', presentationId: 'chosen-id' } }]);
    expect(schema.output.parse(result)).toStrictEqual({
      presentationId: 'chosen-id',
      title: 'Deck',
    });
  });

  it('rejects creation fields the API would ignore', () => {
    expect(() => schema.input.parse({ title: 'Deck', slides: [] })).toThrow();
    expect(() => schema.input.parse({ presentationId: 'chosen-id' })).toThrow();
  });
});
