import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { assertWithinCap, MAX_DOWNLOAD_BYTES } from '../../../lib/limits.js';
import { forGoogle } from '../../../lib/optionality.js';
import { isTextLike, MEDIA_DEFERRAL, mediaBuffer, textExportMime } from '../../lib/content.js';
import type { schema } from './schema.js';

export async function handler(
  drive: drive_v3.Drive,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data: meta } = await drive.files.get({
    fileId: args.fileId,
    fields: 'mimeType,size,name,webViewLink,driveId',
    supportsAllDrives: true,
  });
  const mimeType = meta.mimeType ?? '';

  const exportMime = textExportMime(mimeType);
  const metadata = {
    title: meta.name ?? undefined,
    viewUrl: meta.webViewLink ?? undefined,
    sharedDriveId: meta.driveId ?? undefined,
    textFormattingNotSupported: !exportMime && !isTextLike(mimeType),
    ...(args.includeComments && !exportMime && { commentsNotSupported: true }),
  };

  if (exportMime) {
    const res = await drive.files.export(
      { fileId: args.fileId, mimeType: exportMime },
      { responseType: 'arraybuffer' },
    );
    // Native exports stay uncapped on purpose: Google's own export limit
    // (about 10 MB) sits under the suite ceiling (src/lib/limits.ts).
    const fileContent = mediaBuffer(res).toString('utf8');
    if (!args.includeComments) return { ...metadata, fileContent };
    const commentThreads = await listThreads(drive, args.fileId);
    // Exported text has no editor positions. Keep references at the end
    // so repeated text and unanchored comments cannot point to the wrong passage.
    const references = commentThreads.map(({ commentId }) => `[comment:${commentId}]`);
    return {
      ...metadata,
      fileContent: [fileContent, ...references].join('\n'),
      commentThreads,
    };
  }

  if (metadata.textFormattingNotSupported) {
    return { ...metadata, fileContent: '' };
  }
  // The same ceiling download_file_content enforces: blobs buffer whole into a
  // JSON string, so an uncapped read is a self-inflicted OOM on a large CSV.
  assertWithinCap(meta.size, {
    limit: MAX_DOWNLOAD_BYTES,
    subject: 'File',
    action: 'content reads',
    deferral: MEDIA_DEFERRAL,
  });
  const res = await drive.files.get(
    { fileId: args.fileId, alt: 'media', supportsAllDrives: true },
    { responseType: 'arraybuffer' },
  );
  const bytes = mediaBuffer(res);
  // Re-check what actually arrived: the metadata size is a separate earlier
  // call, absent on some blobs, and content can change between the two.
  assertWithinCap(bytes.byteLength, {
    limit: MAX_DOWNLOAD_BYTES,
    subject: 'File content',
    action: 'content reads',
    deferral: MEDIA_DEFERRAL,
  });
  return { ...metadata, fileContent: bytes.toString('utf8') };
}

const POST_FIELDS = 'id,content,author(displayName),modifiedTime';

function post(data: drive_v3.Schema$Comment | drive_v3.Schema$Reply) {
  return {
    postId: data.id ?? '',
    content: data.content ?? undefined,
    authorName: data.author?.displayName ?? undefined,
    modifiedTime: data.modifiedTime ?? undefined,
  };
}

async function listThreads(drive: drive_v3.Drive, fileId: string) {
  const threads: NonNullable<z.infer<typeof schema.output>['commentThreads']> = [];
  let pageToken: string | undefined;
  do {
    const { data } = await drive.comments.list(
      forGoogle({
        fileId,
        fields: `nextPageToken,comments(${POST_FIELDS},resolved,replies(${POST_FIELDS},deleted))`,
        pageToken,
      }),
    );
    for (const comment of data.comments ?? []) {
      const headPost = post(comment);
      threads.push({
        commentId: headPost.postId,
        status:
          comment.resolved == null ? 'STATUS_UNSPECIFIED' : comment.resolved ? 'RESOLVED' : 'OPEN',
        headPost,
        replies: (comment.replies ?? []).filter((reply) => !reply.deleted).map(post),
      });
    }
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken);
  return threads;
}
