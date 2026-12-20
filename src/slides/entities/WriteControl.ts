import { z } from 'zod';

/**
 * Provides control over how write requests are executed.
 * @see https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/update_presentation#WriteControl
 */
export const WriteControl = z.strictObject({
  requiredRevisionId: z
    .string()
    .optional()
    .describe(
      "The revision ID of the presentation required for the write request. If specified and the required revision ID doesn't match the presentation's current revision ID, the request is not processed and returns a 400 bad request error.",
    ),
});
