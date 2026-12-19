import type { z } from 'zod';
import { narrow } from '../../lib/utils/narrow.js';
import { PickedMediaItem } from '../entities/PickedMediaItem.js';

/** The REST PickedMediaItem as Google sends it: every field optional, enums as open strings. */
export type RestPickedMediaItem = {
  id?: string;
  createTime?: string;
  type?: string;
  mediaFile?: {
    baseUrl?: string;
    mimeType?: string;
    filename?: string;
    mediaFileMetadata?: {
      width?: number;
      height?: number;
      cameraMake?: string;
      cameraModel?: string;
      photoMetadata?: {
        focalLength?: number;
        apertureFNumber?: number;
        isoEquivalent?: number;
        exposureTime?: string;
      };
      videoMetadata?: { fps?: number; processingStatus?: string };
    };
  };
};

const metadataShape = PickedMediaItem.shape.mediaFile
  .unwrap()
  .shape.mediaFileMetadata.unwrap().shape;

export function projectPickedMediaItem(item: RestPickedMediaItem): z.infer<typeof PickedMediaItem> {
  const file = item.mediaFile;
  const metadata = file?.mediaFileMetadata;
  const photo = metadata?.photoMetadata;
  const video = metadata?.videoMetadata;
  return {
    id: item.id ?? '',
    createTime: item.createTime,
    type: narrow(item.type, PickedMediaItem.shape.type.unwrap().options),
    mediaFile: file && {
      baseUrl: file.baseUrl,
      mimeType: file.mimeType,
      filename: file.filename,
      mediaFileMetadata: metadata && {
        width: metadata.width,
        height: metadata.height,
        cameraMake: metadata.cameraMake,
        cameraModel: metadata.cameraModel,
        photoMetadata: photo && {
          focalLength: photo.focalLength,
          apertureFNumber: photo.apertureFNumber,
          isoEquivalent: photo.isoEquivalent,
          exposureTime: photo.exposureTime,
        },
        videoMetadata: video && {
          fps: video.fps,
          processingStatus: narrow(
            video.processingStatus,
            metadataShape.videoMetadata.unwrap().shape.processingStatus.unwrap().options,
          ),
        },
      },
    },
  };
}
