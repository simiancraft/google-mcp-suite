import { z } from 'zod';
import { SharedDriveMetadata } from '../../entities/SharedDrive.js';

export const schema = {
  input: z.strictObject({
    sharedDriveId: z.string().describe('Required. The ID of the shared drive to get.'),
  }),
  output: SharedDriveMetadata,
};
