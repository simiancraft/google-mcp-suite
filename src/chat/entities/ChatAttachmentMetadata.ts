import { z } from 'zod';

/** Metadata for a file attached to a Chat message. */
export const ChatAttachmentMetadata = z.object({
  attachmentId: z.string().optional().describe('Full attachment resource name.'),
  filename: z.string().optional().describe('Original file name.'),
  mimeType: z.string().optional().describe('Content MIME type.'),
  source: z.enum(['DRIVE_FILE', 'UPLOADED_CONTENT']).optional().describe('Origin of the file.'),
  driveFileId: z.string().optional().describe('Drive file ID for Drive attachments.'),
});
