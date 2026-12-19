import type { drive_v3 } from '@googleapis/drive';
import { narrow } from '../../lib/utils/narrow.js';
import { Change } from '../entities/Change.js';
import { METHOD_FILE_FIELDS, projectFile } from './file.js';
import { projectSharedDrive, SHARED_DRIVE_FIELDS } from './shared-drive.js';

/** The `fields` selection backing the Change projection. */
export const CHANGE_FIELDS =
  'removed,fileId,time,driveId,changeType,' +
  `file(${METHOD_FILE_FIELDS}),drive(${SHARED_DRIVE_FIELDS})`;

/**
 * Project a REST change onto the Change shape, cleaning nulls to undefined.
 * A removal carries no `file` or `drive`, so both stay absent; an unknown
 * `changeType` drops rather than masquerades.
 */
export function projectChange(data: drive_v3.Schema$Change): Change {
  return {
    removed: data.removed ?? undefined,
    file: data.file ? projectFile(data.file) : undefined,
    fileId: data.fileId ?? undefined,
    time: data.time ?? undefined,
    driveId: data.driveId ?? undefined,
    changeType: narrow(data.changeType, Change.shape.changeType.unwrap().options),
    drive: data.drive ? projectSharedDrive(data.drive) : undefined,
  };
}
