import { describe, expect, it } from 'bun:test';
import type { calendar_v3 } from '@googleapis/calendar';
import { handler } from './handler.js';
import { schema } from './schema.js';

function fakeCalendar() {
  const calls: calendar_v3.Params$Resource$Channels$Stop[] = [];
  const calendar = {
    channels: {
      stop: async (params: calendar_v3.Params$Resource$Channels$Stop) => {
        calls.push(params);
        return { data: undefined };
      },
    },
  } as unknown as calendar_v3.Calendar;
  return { calendar, calls };
}

const channelId = '01234567-89ab-cdef-0123-456789abcdef';
const resourceId = 'o3hgv1538sdjfh';

describe('stop_channel', () => {
  it('sends the channel id and resource id as the body and confirms them on an empty response', async () => {
    const { calendar, calls } = fakeCalendar();
    const result = await handler(calendar, schema.input.parse({ channelId, resourceId }));
    expect(calls).toStrictEqual([{ requestBody: { id: channelId, resourceId } }]);
    expect(schema.output.parse(result)).toStrictEqual({ channelId, resourceId });
  });

  it('requires both identifiers, non-empty', () => {
    expect(schema.input.safeParse({ channelId }).success).toBe(false);
    expect(schema.input.safeParse({ resourceId }).success).toBe(false);
    expect(schema.input.safeParse({ channelId, resourceId: '' }).success).toBe(false);
    expect(schema.input.safeParse({ channelId: '', resourceId }).success).toBe(false);
  });
});
