import { z } from 'zod';
import { messagePage } from '../../entities/ChatMessage.js';
import { SearchParameters } from '../../entities/SearchParameters.js';

export const schema = {
  input: z.strictObject({
    searchParameters: SearchParameters.describe('Search criteria across accessible conversations.'),
    pageSize: z.int().optional().describe('Maximum results, default 25, capped at 100.'),
    pageToken: z.string().optional().describe('Token from the previous search_messages page.'),
  }),
  output: messagePage,
};
