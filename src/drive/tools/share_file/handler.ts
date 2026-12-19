import type { drive_v3 } from '@googleapis/drive';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { schema } from './schema.js';

type Input = z.infer<typeof schema.input>;

async function findGrant(drive: drive_v3.Drive, { fileId, emailAddress }: Input) {
  let pageToken: string | undefined;
  do {
    const { data } = await drive.permissions.list(
      forGoogle({
        fileId,
        pageToken,
        supportsAllDrives: true,
        fields: 'nextPageToken,permissions(id,type,emailAddress,role)',
      }),
    );
    const grant = data.permissions?.find((p) =>
      emailAddress
        ? p.emailAddress?.toLowerCase() === emailAddress.toLowerCase()
        : p.type === 'anyone',
    );
    if (grant) return grant;
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken);
  return undefined;
}

export async function handler(
  drive: drive_v3.Drive,
  args: Input,
): Promise<z.infer<typeof schema.output>> {
  const { fileId, role, emailAddress, chatSpaceId, permissionId, expirationTime } = args;
  if (chatSpaceId !== undefined)
    throw new Error('Drive REST v3 Permission has no Chat space grantee.');
  if (
    Boolean(emailAddress) === Boolean(permissionId) ||
    (permissionId && permissionId !== 'anyoneWithLink')
  ) {
    throw new Error(
      'Specify exactly one recipient: emailAddress or permissionId "anyoneWithLink".',
    );
  }
  const params = { fileId, supportsAllDrives: true };
  const result: z.infer<typeof schema.output> = {};
  if (permissionId) {
    if (expirationTime) throw new Error('Public link permissions cannot expire.');
    // Resolve the link before granting public access so a failed read leaves no grant.
    const { data } = await drive.files.get({ ...params, fields: 'webViewLink' });
    if (!data.webViewLink) throw new Error('Drive returned no webViewLink for this item.');
    result.shareableLink = data.webViewLink;
  }

  const grant = await findGrant(drive, args);
  if (grant) {
    const ranks: string[] = [...schema.input.shape.role.options, 'owner'];
    if (!grant.id || !grant.role || !ranks.includes(grant.role))
      throw new Error('Cannot determine the existing Drive permission ID and role.');
    const upgrade = ranks.indexOf(role) > ranks.indexOf(grant.role);
    if (upgrade || expirationTime) {
      await drive.permissions.update({
        ...params,
        permissionId: grant.id,
        requestBody: forGoogle({ role: upgrade ? role : grant.role, expirationTime }),
      });
    }
  } else {
    await drive.permissions.create({
      ...params,
      ...(emailAddress && { sendNotificationEmail: true }),
      requestBody: emailAddress
        ? forGoogle({
            type: emailAddress.toLowerCase().endsWith('@googlegroups.com') ? 'group' : 'user',
            emailAddress,
            role,
            expirationTime,
          })
        : { type: 'anyone', role, allowFileDiscovery: false },
    });
  }
  return result;
}
