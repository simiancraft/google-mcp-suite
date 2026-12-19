import { z } from 'zod';

/**
 * The receipt for content the server wrote to a local file instead of
 * returning it. A suite extension: Drive's REST surface returns exported and
 * downloaded bytes as the response body, which the JSON-only MCP wire cannot
 * carry, so the server writes them to the `savePath` the caller names and
 * returns this in their place (issue #38). A receipt exists only for a file
 * that is complete at `path`.
 * @see https://developers.google.com/workspace/drive/api/guides/manage-downloads
 */
export const SavedFile = z.object({
  path: z.string().describe('The path the content was written to, with symlinks resolved.'),
  mimeType: z.string().describe('The MIME type of the saved content.'),
  size: z.number().describe('The size of the saved content in bytes.'),
});
export type SavedFile = z.infer<typeof SavedFile>;
