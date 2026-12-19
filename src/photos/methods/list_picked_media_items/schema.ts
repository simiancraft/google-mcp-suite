import { z } from 'zod';
import { PickedMediaItem } from '../../entities/PickedMediaItem.js';

export const schema = {
  input: z.strictObject({
    sessionId: z
      .string()
      .min(1)
      .describe('The id returned by create_picker_session, once get_session reports it ready.'),
    pageSize: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe(
        'The maximum number of media items to return (default 50, max 100). The service may return fewer, including zero.',
      ),
    pageToken: z
      .string()
      .optional()
      .describe('The nextPageToken from the previous call, to retrieve the subsequent page.'),
  }),
  output: z.object({
    mediaItems: z.array(PickedMediaItem).describe('A page of picked media items.'),
    nextPageToken: z
      .string()
      .optional()
      .describe(
        'Pass as pageToken to retrieve the next page, even after an empty page. If omitted, there are no subsequent pages.',
      ),
  }),
};
