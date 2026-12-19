import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectFile } from '../../lib/file.js';
import { tokenize, translateQuery } from '../../lib/query.js';
import { metadataFields } from '../metadata.js';
import type { schema } from './schema.js';

function searchQuery(query = ''): string {
  const q = translateQuery(query);
  if (!q) return 'trashed = false';
  const explicitTrash = tokenize(query).some(
    (token) => token.kind === 'word' && token.text === 'trashed',
  );
  return explicitTrash ? q : `(${q}) and trashed = false`;
}

// REST sorts ascending when the direction is omitted.
function searchOrder(orderBy?: string): string | undefined {
  if (!orderBy) return undefined;
  const [field, direction] = orderBy.split(/ +/);
  return direction === 'asc' ? field : `${field} desc`;
}

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await drive.files.list(
    forGoogle({
      q: searchQuery(args.query),
      orderBy: searchOrder(args.orderBy),
      pageSize: args.pageSize,
      pageToken: args.pageToken,
      fields: `nextPageToken,files(${metadataFields(args.includeRichMetadata)})`,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    }),
  );
  return {
    files: (data.files ?? []).map(projectFile),
    nextPageToken: data.nextPageToken ?? undefined,
  };
}
