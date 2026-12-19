import { z } from 'zod';

export const PickingConfig = z.strictObject({
  maxItemCount: z
    .string()
    .regex(/^\d+$/)
    .optional()
    .describe(
      'Maximum items to pick as an int64 string. Zero or omitted defaults to 2000. Google caps larger values at 2000.',
    ),
});

/** A Google Photos session in which the user picks photos and videos. */
export const PickingSession = z.object({
  id: z.string().min(1).describe('Google-generated session ID. Pass as sessionId when polling.'),
  pickerUri: z.url().describe('Open in the owning account’s browser to select media.'),
  expireTime: z.iso
    .datetime({ offset: true })
    .describe('RFC 3339 time when access to the session and its media expires.'),
  pickingConfig: PickingConfig.optional().describe('Selection settings fixed at creation.'),
  mediaItemsSet: z
    .boolean()
    .default(false)
    .describe('True when the user has finished picking media.'),
  pollingConfig: z
    .object({
      pollInterval: z.string().describe('Recommended delay between reads, such as 2s.'),
      timeoutIn: z.string().describe('Remaining polling duration. Stop immediately at 0s.'),
    })
    .optional()
    .describe('Polling guidance while the selection is pending.'),
});

export function readSession(data: unknown) {
  const session = PickingSession.parse(data);
  if (Date.parse(session.expireTime) <= Date.now()) throw new Error('Picker session expired.');
  return session;
}
