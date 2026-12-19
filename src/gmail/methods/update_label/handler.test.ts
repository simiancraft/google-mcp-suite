import { describe, expect, it } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeGmail(captured: { name?: string | undefined }): gmail_v1.Gmail {
  return {
    users: {
      labels: {
        patch: async (params: gmail_v1.Params$Resource$Users$Labels$Patch) => {
          captured.name = params.requestBody?.name ?? undefined;
          return {
            data: {
              id: 'L1',
              type: 'user',
              labelListVisibility: 'labelHide',
              name: params.requestBody?.name,
            },
          };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('update_label', () => {
  it('patches the label and projects it', async () => {
    const captured: { name?: string | undefined } = {};
    const result = await handler(fakeGmail(captured), {
      labelId: 'L1',
      name: 'Renamed',
    });
    expect(captured.name).toBe('Renamed');
    expect(result).toMatchObject({
      labelId: 'L1',
      labelType: 'USER',
      labelListVisibility: 'LABEL_HIDE',
      name: 'Renamed',
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });
});
