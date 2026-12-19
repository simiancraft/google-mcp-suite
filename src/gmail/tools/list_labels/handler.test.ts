import { describe, expect, it } from 'bun:test';
import type { gmail_v1 } from '@googleapis/gmail';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeGmail(labels: gmail_v1.Schema$Label[]): gmail_v1.Gmail {
  return {
    users: {
      labels: {
        list: async (params: gmail_v1.Params$Resource$Users$Labels$List) => {
          expect(params).toStrictEqual({ userId: 'me' });
          return { data: { labels } };
        },
      },
    },
  } as unknown as gmail_v1.Gmail;
}

describe('list_labels', () => {
  it('projects REST labels onto the documented shape (id -> labelId)', async () => {
    const gmail = fakeGmail([
      { id: 'INBOX', name: 'INBOX', type: 'system', color: { textColor: '#000000' } },
      { id: 'Label_1', name: 'Work', color: { textColor: '#000000', backgroundColor: '#ffffff' } },
    ]);

    const result = await handler(gmail);

    expect(JSON.parse(JSON.stringify(result))).toStrictEqual({
      labels: [
        { labelId: 'INBOX', name: 'INBOX', labelType: 'SYSTEM' },
        {
          labelId: 'Label_1',
          name: 'Work',
          color: { textColor: '#000000', backgroundColor: '#ffffff' },
          colorPreset: 'LABEL_COLOR_PRESET_WHITE',
        },
      ],
    });
    expect(() => schema.output.parse(result)).not.toThrow();
  });
});
