import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    fileId: z
      .string()
      .min(1)
      .describe('ID of the file, folder, or shared drive. Sharing a shared drive adds a member.'),
    role: z
      .enum(['reader', 'commenter', 'writer', 'fileOrganizer', 'organizer'])
      .describe(
        'Role to grant. Organizer roles are limited to shared drives and fileOrganizer also applies to folders in them.',
      ),
    emailAddress: z
      .string()
      .min(1)
      .optional()
      .describe(
        'User or group email address. Choose exactly one of emailAddress, chatSpaceId, or permissionId.',
      ),
    chatSpaceId: z
      .string()
      .optional()
      .describe('Chat space in spaces/{space} format. Unsupported by Drive REST v3.'),
    permissionId: z
      .literal('anyoneWithLink')
      .optional()
      .describe('Enable public access for anyone with the link.'),
    expirationTime: z.iso
      .datetime({ offset: true })
      .optional()
      .describe(
        'Future RFC 3339 time within one year for user or group grants. Folders require reader. Shared drive roots cannot expire.',
      ),
  }),
  output: z.strictObject({
    shareableLink: z
      .string()
      .optional()
      .describe('Browser link returned for anyoneWithLink sharing.'),
  }),
};
