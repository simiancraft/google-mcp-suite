import type { drive_v3 } from '@googleapis/drive';
import { forGoogle } from '../../lib/optionality.js';
import type { Channel, ChannelInput } from '../entities/Channel.js';

/**
 * Build the REST Channel body both watch methods send as `requestBody`, from
 * the flat channel parameters of their input. A watch method passes its whole
 * parsed input; only the channel fields are read, so the resource parameters
 * beside them (fileId, pageToken, filters) never leak into the body.
 *
 * `web_hook` is the delivery mechanism the push guide documents, so it is
 * sent here rather than asked of the caller.
 */
export function channelRequestBody(input: ChannelInput): drive_v3.Schema$Channel {
  return forGoogle({
    id: input.channelId,
    type: 'web_hook',
    address: input.address,
    token: input.token,
    expiration: input.expiration,
  });
}

/**
 * Project a REST Channel onto the Channel shape, cleaning nulls to undefined.
 *
 * `id` falls back to the channel ID the caller sent, which is the true value
 * (EXTENDING.md, "Identity fields fall back to sentinels": prefer the input
 * over a sentinel where it carries the value). `resourceId` is assigned by
 * Google and has no input to fall back to, so it takes the uniform `''`.
 */
export function projectChannel(data: drive_v3.Schema$Channel, channelId: string): Channel {
  return {
    id: data.id ?? channelId,
    resourceId: data.resourceId ?? '',
    resourceUri: data.resourceUri ?? undefined,
    token: data.token ?? undefined,
    expiration: data.expiration ?? undefined,
  };
}
