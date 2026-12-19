import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { channelRequestBody, projectChannel } from '../../lib/channel.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await drive.changes.watch(
    forGoogle({
      pageToken: args.pageToken,
      driveId: args.driveId,
      includeRemoved: args.includeRemoved,
      restrictToMyDrive: args.restrictToMyDrive,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      requestBody: channelRequestBody(args),
    }),
  );
  return projectChannel(data, args.channelId);
}
