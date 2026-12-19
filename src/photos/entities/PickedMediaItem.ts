import { z } from 'zod';

const PhotoMetadata = z.strictObject({
  focalLength: z
    .number()
    .optional()
    .describe('Focal length of the camera lens with which the photo was taken.'),
  apertureFNumber: z
    .number()
    .optional()
    .describe('Aperture f number of the camera lens with which the photo was taken.'),
  isoEquivalent: z
    .number()
    .int()
    .optional()
    .describe('ISO of the camera with which the photo was taken.'),
  exposureTime: z
    .string()
    .optional()
    .describe(
      'Exposure time of the camera aperture when the photo was taken, as a duration such as 3.5s.',
    ),
});

const VideoMetadata = z.strictObject({
  fps: z.number().optional().describe('Frame rate of the video.'),
  processingStatus: z
    .enum(['PROCESSING', 'READY', 'FAILED'])
    .optional()
    .describe(
      'Processing status of the video. Attempting to download a video not in the READY state may fail. Absent when unspecified.',
    ),
});

const MediaFileMetadata = z.strictObject({
  width: z.number().int().optional().describe('Original width (in pixels) of the media file.'),
  height: z.number().int().optional().describe('Original height (in pixels) of the media file.'),
  cameraMake: z
    .string()
    .optional()
    .describe('Brand of the camera with which the media was captured.'),
  cameraModel: z
    .string()
    .optional()
    .describe('Model of the camera with which the media was captured.'),
  photoMetadata: PhotoMetadata.optional().describe(
    'Metadata for a photo media type. Some of these fields may not be set.',
  ),
  videoMetadata: VideoMetadata.optional().describe('Metadata for a video media type.'),
});

const MediaFile = z.strictObject({
  baseUrl: z
    .url()
    .optional()
    .describe(
      'A URL to fetch the media file’s bytes. It is not directly usable: the documented download parameters must be appended first.',
    ),
  mimeType: z.string().optional().describe('MIME type of the media file. For example, image/jpeg.'),
  filename: z.string().optional().describe('Filename of the media file.'),
  mediaFileMetadata: MediaFileMetadata.optional().describe(
    'Metadata related to the media file, such as height and width.',
  ),
});

/**
 * Representation of a photo or video that was picked by the user.
 *
 * @see https://developers.google.com/photos/picker/reference/rest/v1/mediaItems
 */
export const PickedMediaItem = z.strictObject({
  id: z
    .string()
    .describe(
      'Identifier for the media item. This is a persistent identifier that can be used between sessions to identify this media item.',
    ),
  createTime: z.iso
    .datetime({ offset: true })
    .optional()
    .describe(
      'RFC 3339 time when the media item was created (not when it was uploaded to Google Photos).',
    ),
  type: z
    .enum(['PHOTO', 'VIDEO'])
    .optional()
    .describe('The type of this media item. Absent when unspecified; do not infer one.'),
  mediaFile: MediaFile.optional().describe('The media file that constitutes this media item.'),
});
