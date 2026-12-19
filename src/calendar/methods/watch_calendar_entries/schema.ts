import { z } from 'zod';
import { AclRole } from '../../entities/AclRole.js';
import { Channel, ChannelInput } from '../../entities/Channel.js';

export const schema = {
  input: z.strictObject({
    ...ChannelInput.shape,
    minAccessRole: AclRole.exclude(['none'])
      .optional()
      .describe(
        'The minimum access role for the user in the watched entries. The default is no restriction.',
      ),
    showDeleted: z
      .boolean()
      .optional()
      .describe('Whether to include deleted calendar list entries. The default is false.'),
    showHidden: z
      .boolean()
      .optional()
      .describe('Whether to show hidden entries. The default is false.'),
    showOwnOrganizationOnly: z
      .boolean()
      .optional()
      .describe(
        "Whether to show only entries for calendars from the user's organization (Google Workspace only). The default is false.",
      ),
  }),
  output: Channel,
};
