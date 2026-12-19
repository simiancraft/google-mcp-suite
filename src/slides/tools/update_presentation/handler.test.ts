import { expect, it } from 'bun:test';
import type { slides_v1 } from '@googleapis/slides';
import { handler } from './handler.js';
import { schema } from './schema.js';

const requests = [
  { createSlide: { objectId: 'slide-9', insertionIndex: 1 } },
  { insertText: { objectId: 'title', text: 'Hello', insertionIndex: 0 } },
  { deleteObject: { objectId: 'old-shape' } },
];
// Requests without a reply return an empty object in their position.
const replies = [{ createSlide: { objectId: 'slide-9' } }, {}, {}];

function stub(respond: () => Promise<{ data: Record<string, unknown> }>) {
  const calls: unknown[] = [];
  const batchUpdate = async (params: unknown) => {
    calls.push(params);
    return respond();
  };
  return { slides: { presentations: { batchUpdate } } as unknown as slides_v1.Slides, calls };
}

it('sends a mixed batch in order without write control and returns replies in request order', async () => {
  const { slides, calls } = stub(async () => ({ data: { presentationId: 'deck', replies } }));
  const result = await handler(slides, schema.input.parse({ presentationId: 'deck', requests }));
  expect(calls).toStrictEqual([{ presentationId: 'deck', requestBody: { requests } }]);
  expect(schema.output.parse(result)).toStrictEqual({ replies });
});

it('forwards write control and returns only the replies the MCP contract documents', async () => {
  const writeControl = { requiredRevisionId: 'rev-1' };
  const { slides, calls } = stub(async () => ({
    data: {
      presentationId: 'deck',
      replies,
      writeControl: { requiredRevisionId: 'rev-2' },
      commentUpdateState: 'NO_UPDATES_REQUESTED',
    },
  }));
  const result = await handler(
    slides,
    schema.input.parse({ presentationId: 'deck', requests, writeControl }),
  );
  expect(calls).toStrictEqual([
    { presentationId: 'deck', requestBody: { requests, writeControl } },
  ]);
  expect(result).toStrictEqual({ replies });
  expect(schema.output.parse(result)).toStrictEqual({ replies });
});

it('returns an empty reply list when Google omits replies', async () => {
  const { slides } = stub(async () => ({ data: { presentationId: 'deck' } }));
  const result = await handler(slides, schema.input.parse({ presentationId: 'deck', requests }));
  expect(schema.output.parse(result)).toStrictEqual({ replies: [] });
});

it('propagates a Google rejection after a single call, without resending the batch', async () => {
  const rejection = new Error(
    'Invalid requests[2].deleteObject: The object (old-shape) could not be found.',
  );
  const { slides, calls } = stub(async () => {
    throw rejection;
  });
  const args = schema.input.parse({
    presentationId: 'deck',
    requests,
    writeControl: { requiredRevisionId: 'stale' },
  });
  await expect(handler(slides, args)).rejects.toBe(rejection);
  expect(calls).toHaveLength(1);
});

it('requires presentationId and requests, and rejects keys outside the MCP contract', () => {
  const valid = { presentationId: 'deck', requests };
  expect(schema.input.safeParse(valid).success).toBe(true);
  expect(schema.input.safeParse({ ...valid, writeControl: {} }).success).toBe(true);
  expect(schema.input.safeParse({ requests }).success).toBe(false);
  expect(schema.input.safeParse({ presentationId: 'deck' }).success).toBe(false);
  expect(schema.input.safeParse({ ...valid, requests: ['createSlide'] }).success).toBe(false);
  expect(schema.input.safeParse({ ...valid, includeReplies: true }).success).toBe(false);
  expect(
    schema.input.safeParse({ ...valid, writeControl: { targetRevisionId: 'rev-1' } }).success,
  ).toBe(false);
});
