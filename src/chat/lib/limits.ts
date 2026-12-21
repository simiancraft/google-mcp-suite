/**
 * Chat's mediaUpload.maxSize for media.upload: the cap on one attachment's
 * bytes, and so the bound for a transfer that travels through a file on this
 * server instead of a base64 JSON string. Enforced locally through the shared
 * `assertWithinCap`.
 * @see https://chat.googleapis.com/$discovery/rest?version=v1
 */
export const MAX_MEDIA_BYTES = 200 * 1024 * 1024;
