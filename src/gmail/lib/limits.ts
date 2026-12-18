/**
 * Gmail's mediaUpload.maxSize for messages.send, drafts.create, and
 * drafts.update: the cap on the RFC 822 media bytes, the same for every
 * upload protocol. Enforced locally through the shared `assertWithinCap`.
 * @see https://gmail.googleapis.com/$discovery/rest?version=v1
 */
export const MAX_MESSAGE_BYTES = 35 * 1024 * 1024;

/** Gmail's mediaUpload.maxSize for messages.insert and messages.import. */
export const MAX_STORED_MESSAGE_BYTES = 150 * 1024 * 1024;
