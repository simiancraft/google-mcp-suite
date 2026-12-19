import { expect, it } from 'bun:test';
import type { drive_v3 } from '@googleapis/drive';
import { handler } from './handler.js';
import { schema } from './schema.js';

const thread = { fileId: 'F1', commentId: 'C1' };

for (const [operation, action] of [
  ['RESOLVE', 'resolve'],
  ['REOPEN', 'reopen'],
] as const) {
  it(`maps ${operation} to a bare ${action} action and returns an empty response`, async () => {
    const calls: drive_v3.Params$Resource$Replies$Create[] = [];
    const drive = {
      replies: {
        create: async (params: drive_v3.Params$Resource$Replies$Create) => {
          calls.push(params);
          return { data: { id: 'R2' } };
        },
      },
    } as unknown as drive_v3.Drive;
    const result = await handler(drive, schema.input.parse({ ...thread, operation }));
    expect(calls).toStrictEqual([{ ...thread, requestBody: { action }, fields: 'id' }]);
    expect(schema.output.parse(result)).toEqual({});
  });
}

it('requires an explicit operation and rejects reply content', () => {
  for (const input of [
    {},
    { operation: 'OPERATION_UNSPECIFIED' },
    { operation: 'resolve' },
    { operation: 'RESOLVE', replyContent: 'Done' },
  ]) {
    expect(schema.input.safeParse({ ...thread, ...input }).success).toBe(false);
  }
});
