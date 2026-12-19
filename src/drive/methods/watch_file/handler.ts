import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { channelRequestBody, projectChannel } from '../../lib/channel.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await drive.files.watch({
    fileId: args.fileId,
    supportsAllDrives: true,
    requestBody: channelRequestBody(args),
  });
  return projectChannel(data, args.channelId);
}
