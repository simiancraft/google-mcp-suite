import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { projectRevision } from '../../lib/revision.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  { fileId }: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data: file, headers } = await drive.files.get({
    fileId,
    supportsAllDrives: true,
    fields: 'headRevisionId,capabilities(canDownload)',
  });
  const revisions: z.infer<typeof schema.output>['revisions'] = [];
  let pageToken: string | undefined;
  do {
    const { data } = await drive.revisions.list(
      forGoogle({
        fileId,
        pageToken,
        fields:
          'nextPageToken,revisions(id,mimeType,modifiedTime,lastModifyingUser(displayName),' +
          'keepForever,published,publishedLink,publishAuto,publishedOutsideDomain)',
      }),
    );
    for (const raw of data.revisions ?? []) {
      const revision = projectRevision(raw);
      // Earlier blob versions must be pinned to be downloadable.
      const unpinnedHistory =
        file.headRevisionId && file.headRevisionId !== revision.id && !revision.keepForever;
      revisions.push({
        id: revision.id,
        mimeType: revision.mimeType,
        modifiedTime: revision.modifiedTime,
        lastModifyingUserName: revision.lastModifyingUser?.displayName,
        pinned: revision.keepForever,
        canDownload: unpinnedHistory ? false : file.capabilities?.canDownload,
        fileEtag: headers?.['etag'],
        publishMetadata: revision.published
          ? {
              publishedUrl: revision.publishedLink,
              autoPublishEnabled: revision.publishAuto,
              publishedOutsideDomain: revision.publishedOutsideDomain,
              publishedRevisionId: revision.id,
            }
          : undefined,
      });
    }
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken);
  return { revisions };
}
