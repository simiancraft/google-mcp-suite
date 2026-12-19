import { z } from 'zod';
import { messagePage } from '../../entities/ChatMessage.js';

export const schema = {
  input: z.strictObject({
    conversationId: z.string().describe('Conversation resource name spaces/{space}.'),
    threadId: z.string().optional().describe('Limit to spaces/{space}/threads/{thread}.'),
    pageSize: z.int().optional().describe('Maximum messages, default 20, capped at 50.'),
    pageToken: z.string().optional().describe('Token from the previous list_messages page.'),
    startTime: z.string().optional().describe('Created after this ISO 8601 timestamp.'),
    endTime: z.string().optional().describe('Created before this ISO 8601 timestamp.'),
  }),
  output: messagePage,
};
