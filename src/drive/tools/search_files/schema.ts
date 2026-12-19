import { z } from 'zod';
import { File } from '../../entities/File.js';
import { includeRichMetadata, metadataOptions } from '../metadata.js';

export const schema = {
  input: metadataOptions.safeExtend({
    query: z
      .string()
      .optional()
      .describe(
        'The search query, as `query_term operator values` clauses combined with and, or, ' +
          "not, and parentheses; string values take single quotes with embedded quotes escaped as \\'. " +
          'Supported terms: title (contains, =, !=), fullText (contains), mimeType (contains, =, !=), ' +
          'modifiedTime, viewedByMeTime, createdTime (<=, <, =, !=, >, >=; RFC 3339 UTC), ' +
          "parentId (=, !=; use 'root' for My Drive), owner (=, !=; use 'me' for the requesting user), " +
          'sharedWithMe, starred, trashed (default false), readers, writers, properties, appProperties, and labels.',
      ),
    orderBy: z
      .string()
      .regex(/^(?:(?:modifiedTime|viewedByMeTime)(?: +(asc|desc))?)?$/)
      .optional()
      .describe(
        'One of modifiedTime or viewedByMeTime, optionally followed by asc or desc (default desc). Empty or omitted uses REST ordering.',
      ),
    pageToken: z.string().optional().describe('The page token to use for pagination.'),
    pageSize: z.number().int().optional().describe('The maximum number of files to return.'),
    includeRichMetadata,
  }),
  output: z.object({
    files: z.array(File).describe('The list of files.'),
    nextPageToken: z.string().optional().describe('The next page token.'),
  }),
};
