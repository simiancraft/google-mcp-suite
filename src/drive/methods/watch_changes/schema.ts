import { z } from 'zod';
import { Channel, ChannelInput } from '../../entities/Channel.js';

export const schema = {
  input: z.strictObject({
    ...ChannelInput.shape,
    pageToken: z
      .string()
      .describe(
        "A changes feed page token the caller holds; required. Use the 'startPageToken' " +
          "from get_start_page_token or a saved 'newStartPageToken' from list_changes. " +
          'This server stores no token.',
      ),
    driveId: z
      .string()
      .optional()
      .describe(
        'The shared drive from which changes will be returned. If specified the change IDs ' +
          'will be reflective of the shared drive; use the combined drive ID and change ID ' +
          'as an identifier.',
      ),
    includeRemoved: z
      .boolean()
      .optional()
      .describe(
        'Whether to include changes indicating that items have been removed from the list ' +
          'of changes, for example by deletion or loss of access. Defaults to true.',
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
  output: Channel,
};
