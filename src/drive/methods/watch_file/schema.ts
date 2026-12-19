import { z } from 'zod';
import { Channel, ChannelInput } from '../../entities/Channel.js';

export const schema = {
  input: z.strictObject({
    ...ChannelInput.shape,
    fileId: z.string().describe('The ID of the file to watch.'),
  }),
  output: Channel,
};
