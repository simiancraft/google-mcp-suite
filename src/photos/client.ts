import type { OAuth2Client } from 'google-auth-library';

// Picker sessions and mediaItems use JSON. Media GETs use the same account's
// request transport with a validated Google URL and a binary response type.
export type PhotosClient = Pick<OAuth2Client, 'request'>;
