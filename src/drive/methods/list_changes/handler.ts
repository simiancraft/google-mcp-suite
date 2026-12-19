import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { CHANGE_FIELDS, projectChange } from '../../lib/change.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await drive.changes.list(
    forGoogle({
      pageToken: args.pageToken,
      driveId: args.driveId,
      includeCorpusRemovals: args.includeCorpusRemovals,
      includeRemoved: args.includeRemoved,
      pageSize: args.pageSize,
      restrictToMyDrive: args.restrictToMyDrive,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      fields: `nextPageToken,newStartPageToken,changes(${CHANGE_FIELDS})`,
    }),
  );
  return {
    changes: (data.changes ?? []).map(projectChange),
    nextPageToken: data.nextPageToken ?? undefined,
    newStartPageToken: data.newStartPageToken ?? undefined,
  };
}
