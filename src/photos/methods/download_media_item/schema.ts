import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { PickedMediaItem } from '../../entities/PickedMediaItem.js';

const dimension = z.number().int().min(1).max(16383).optional();

export const schema = {
  input: z
    .strictObject({
      mediaItem: PickedMediaItem.describe(
        'The picked media item to download, passed as listed. Its type must be PHOTO or VIDEO, ' +
          'and its mediaFile.baseUrl lasts about 60 minutes. A VIDEO downloads as a high-quality ' +
          'transcode, and only once its videoMetadata.processingStatus is READY.',
      ),
      width: dimension.describe(
        'Maximum width in pixels (1 to 16383). Give it together with height to fetch an image ' +
          'scaled to fit both while keeping its aspect ratio; for a VIDEO that image is a ' +
          'thumbnail. Omit both for the original photo (location Exif removed) or the video.',
      ),
      height: dimension.describe(
        'Maximum height in pixels (1 to 16383). Required with width, and only with it.',
      ),
      savePath: z
        .string()
        .min(1)
        .refine(isAbsolute, 'must be an absolute path')
        .optional()
        .describe(
          'Absolute filesystem path, as this server process sees it (e.g. a WSL /mnt/... path), ' +
            'to write the media bytes to. When set, the bytes are written to disk and ' +
            '`data` is omitted from the response (no large base64 payload); `path` is returned instead. ' +
            'Parent directories are created if missing. ' +
            "Paths inside the suite's config directory are refused, and with GOOGLE_MCP_FILES_DIR set, " +
            'the path must be inside that directory.',
        ),
    })
    .refine((args) => (args.width === undefined) === (args.height === undefined), {
      message: 'width and height must be given together',
    }),
  output: z.object({
    id: z.string().describe('The id of the downloaded media item.'),
    size: z.number().describe('The size of the media in bytes.'),
    data: z
      .string()
      .optional()
      .describe('The media bytes, base64url-encoded. Omitted when savePath was set.'),
    path: z
      .string()
      .optional()
      .describe(
        'The path the media bytes were written to, with symlinks resolved. Present only when savePath was set.',
      ),
  }),
};
