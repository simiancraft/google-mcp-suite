import { z } from 'zod';

/**
 * What a caller supplies to open a notification channel: its own identifier
 * for the channel, the HTTPS address Google delivers to, and the optional
 * correlation token and expiration time.
 *
 * The caller operates the receiver behind `address`. This suite opens and
 * stops channels and never receives or relays a notification (issue #40).
 *
 * Every watch method spreads this shape into its input beside its own
 * resource parameters, so the REST body's bare `id` is named `channelId`.
 * The delivery `type` is not an input; `web_hook` is the mechanism the push
 * guide documents and `lib/channel.ts` sends it.
 *
 * The length limits and the HTTPS requirement come from the push guide, and
 * are checked here so a bad address or an oversize value is refused before a
 * request is sent.
 *
 * @see https://developers.google.com/workspace/drive/api/guides/push
 */
export const ChannelInput = z.strictObject({
  channelId: z
    .string()
    .min(1)
    .max(64)
    .describe(
      'A UUID or similar unique string that identifies this channel, chosen by the caller and unique within the Google Cloud project (maximum 64 characters). Google echoes it in the X-Goog-Channel-ID header of every notification. Use a new value for every channel, including one that replaces an expiring channel.',
    ),
  address: z
    .url({ protocol: /^https$/, error: 'address must be an HTTPS URL (https://...).' })
    .regex(/^https:\/\//, 'address must be an HTTPS URL (https://...).')
    .describe(
      'The address where notifications are delivered for this channel: a public HTTPS URL of a receiver the caller operates, with a valid certificate that is not self-signed. This server does not receive or relay notifications.',
    ),
  token: z
    .string()
    .max(256)
    .optional()
    .describe(
      'An arbitrary string delivered to the target address with each notification delivered over this channel, in the X-Goog-Channel-Token header (maximum 256 characters). Use it to verify and route each POST. Do not put secrets such as OAuth tokens in it.',
    ),
  expiration: z
    .string()
    .regex(/^\d+$/, 'expiration must be a Unix timestamp in milliseconds, as a string of digits.')
    .optional()
    .describe(
      'Date and time of notification channel expiration, expressed as a Unix timestamp, in milliseconds. If unset, the channel expires 3600 seconds (one hour) after the request. The maximum is 86400 seconds (one day) ahead for a file watch and 604800 seconds (one week) ahead for a changes watch. Google applies the more restrictive value; the returned expiration is authoritative.',
    ),
});

export type ChannelInput = z.infer<typeof ChannelInput>;

/**
 * A notification channel: the route by which Google reports that a watched
 * resource changed, by sending an HTTPS POST with no body to the address the
 * channel was opened with.
 *
 * `id` and `resourceId` together are what stop_channel needs, so a caller
 * keeps both. A channel is not renewed automatically: before `expiration`,
 * the caller opens a replacement with a new channel ID.
 *
 * @see https://developers.google.com/workspace/drive/api/reference/rest/v3/channels
 */
export const Channel = z.object({
  id: z.string().describe('A UUID or similar unique string that identifies this channel.'),
  resourceId: z
    .string()
    .describe(
      'An opaque ID that identifies the resource being watched on this channel. Stable across different API versions. Required, with the channel id, to stop the channel.',
    ),
  resourceUri: z
    .string()
    .optional()
    .describe('A version-specific identifier for the watched resource.'),
  token: z
    .string()
    .optional()
    .describe(
      'An arbitrary string delivered to the target address with each notification delivered over this channel.',
    ),
  expiration: z
    .string()
    .optional()
    .describe(
      'Date and time of notification channel expiration, expressed as a Unix timestamp, in milliseconds. Open a replacement channel before this time; channels are not renewed automatically.',
    ),
});

export type Channel = z.infer<typeof Channel>;
