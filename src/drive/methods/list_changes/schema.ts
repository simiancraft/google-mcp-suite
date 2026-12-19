import { z } from 'zod';
import { Change } from '../../entities/Change.js';

export const schema = {
  input: z.strictObject({
    pageToken: z
      .string()
      .describe(
        'The token for continuing a previous list request on the next page. This should be ' +
          "set to the value of 'nextPageToken' from the previous response, to a saved " +
          "'newStartPageToken', or to the 'startPageToken' from get_start_page_token.",
      ),
    driveId: z
      .string()
      .optional()
      .describe(
        'The shared drive from which changes will be returned. If specified the change IDs ' +
          'will be reflective of the shared drive; use the combined drive ID and change ID ' +
          'as an identifier.',
      ),
    includeCorpusRemovals: z
      .boolean()
      .optional()
      .describe(
        'Whether changes should include the file resource if the file is still accessible ' +
          'by the user at the time of the request, even when a file was removed from the ' +
          'list of changes and there will be no further change entries for this file.',
      ),
    includeRemoved: z
      .boolean()
      .optional()
      .describe(
        'Whether to include changes indicating that items have been removed from the list ' +
          'of changes, for example by deletion or loss of access. Defaults to true.',
      ),
    pageSize: z
      .number()
      .int()
      .optional()
      .describe(
        'The maximum number of changes to return. The service may return fewer than this ' +
          'value. If unspecified, at most 100 changes will be returned. The maximum value ' +
          'is 1000; values above 1000 will be coerced to 1000.',
      ),
    restrictToMyDrive: z
      .boolean()
      .optional()
      .describe(
        'Whether to restrict the results to changes inside the My Drive hierarchy. This ' +
          'omits changes to files such as those in the Application Data folder or shared ' +
          'files which have not been added to My Drive.',
      ),
  }),
  output: z.object({
    changes: z
      .array(Change)
      .describe(
        'The list of changes. If nextPageToken is populated, then this list may be ' +
          'incomplete and an additional page of results should be fetched.',
      ),
    nextPageToken: z
      .string()
      .optional()
      .describe(
        'The page token for the next page of changes. This will be absent if the end of ' +
          "the changes list has been reached. The page token doesn't expire.",
      ),
    newStartPageToken: z
      .string()
      .optional()
      .describe(
        'The starting page token for future changes. This will be present only if the end ' +
          "of the current changes list has been reached. The page token doesn't expire. " +
          'Save it as the next checkpoint only after consuming this final page.',
      ),
  }),
};
