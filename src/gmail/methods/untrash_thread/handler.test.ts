import { describe, expect, it } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeGmail(captured: { id?: string | undefined }): gmail_v1.Gmail {
  return {
    users: {
      threads: {
        untrash: async (params: gmail_v1.Params$Resource$Users$Threads$Untrash) => {
          captured.id = params.id ?? undefined;
          return { data: { id: 'T1', messages: [{ id: 'M1' }] } };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('untrash_thread', () => {
  it('leaves the count unknown when Gmail omits messages', async () => {
    const gmail = {
      users: { threads: { untrash: async () => ({ data: {} }) } },
    } as unknown as gmail_v1.Gmail;
    const result = schema.output.parse(await handler(gmail, { threadId: 'T1' }));
    expect(result.messageCount).toBeUndefined();
    expect(result.messages).toEqual([]);
  });

  it('removes the thread from the trash', async () => {
    const captured: { id?: string | undefined } = {};
    const result = await handler(fakeGmail(captured), { threadId: 'T1' });
    expect(captured.id).toBe('T1');
    expect(result).toMatchObject({
      id: 'T1',
      messageCount: 1,
      viewUrl: 'https://mail.google.com/mail/#all/T1',
      messages: [{ id: 'M1' }],
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });
});
