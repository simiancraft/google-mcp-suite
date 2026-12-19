import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { projectFile } from '../../lib/file.js';
import { metadataFields } from '../metadata.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await drive.files.get({
    fileId: args.fileId,
    fields: metadataFields(args.includeRichMetadata),
    supportsAllDrives: true,
  });
  return projectFile(data);
}
