import { z } from 'zod';

/**
 * Provides control over how write requests are executed. Only the MCP
 * toolset documents it: the REST reference, the discovery document, and the
 * installed client's request type carry no such field, though the REST
 * endpoint parses it.
 *
 * @see https://developers.google.com/workspace/sheets/api/reference/mcp/tools_list/update_spreadsheet#WriteControl
 */
export const WriteControl = z.strictObject({
  requiredRevisionId: z
    .string()
    .optional()
    .describe(
      'The revision ID of the spreadsheet that the write request will be applied to. Google documents that a write naming any revision other than the latest is not processed and returns a 400 bad request error. This server forwards the ID to spreadsheets.batchUpdate, which has been observed to apply a write naming an ID that matches no revision, so do not rely on it to guard against a concurrent edit.',
    ),
});

export type WriteControl = z.infer<typeof WriteControl>;
