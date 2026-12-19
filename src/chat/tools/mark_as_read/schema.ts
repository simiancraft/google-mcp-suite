import { z } from 'zod';

// Transcribed from Google's mark_as_read MCP tool page; the citation is the `source`
// field in ./index.ts.
export const schema = {
  input: z.strictObject({
    conversationIds: z
      .array(z.string())
      .max(10)
      .optional()
      .describe(
        'Conversations to mark read, each spaces/{space}, up to 10. Provide at least one conversationIds or threadIds entry.',
      ),
    threadIds: z
      .array(z.string())
      .max(10)
      .optional()
      .describe(
        'Threads to mark read, each spaces/{space}/threads/{thread}, up to 10. Provide at least one conversationIds or threadIds entry.',
      ),
  }),
  output: z.object({
    failedConversationReadStates: z
      .record(z.string(), z.string())
      .describe(
        'Conversations that were not marked read: the key is the zero-based index in conversationIds and the value is the error message. Empty when every conversation succeeded.',
      ),
    failedThreadReadStates: z
      .record(z.string(), z.string())
      .describe(
        'Threads that were not marked read: the key is the zero-based index in threadIds and the value is the error message. Empty when every thread succeeded.',
      ),
  }),
};
