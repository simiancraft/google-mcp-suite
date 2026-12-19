import { z } from 'zod';

// Transcribed from Google's mark_as_unread MCP tool page; the citation is the `source`
// field in ./index.ts.
export const schema = {
  input: z.strictObject({
    lastReadTime: z
      .string()
      .describe(
        'RFC 3339 timestamp to mark unread from, such as 2014-10-02T15:01:23Z, 2014-10-02T15:01:23.045123456Z, or 2014-10-02T15:01:23+05:30. Messages after it become unread. Written only when it is before the current read state; otherwise nothing changes.',
      ),
    conversationId: z
      .string()
      .optional()
      .describe(
        'Conversation to mark unread, spaces/{space}. Set exactly one of conversationId or threadId.',
      ),
    threadId: z
      .string()
      .optional()
      .describe(
        'Thread to mark unread, spaces/{space}/threads/{thread}. Set exactly one of conversationId or threadId.',
      ),
  }),
  output: z.object({}),
};
