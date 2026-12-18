/**
 * Which Google account a consent actually granted. Auth imports no service,
 * so this reads Gmail's `users.getProfile` through the OAuth client itself.
 * @see https://developers.google.com/workspace/gmail/api/reference/rest/v1/users/getProfile
 */
import type { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';

const PROFILE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';

const Profile = z.object({ emailAddress: z.string().min(1) });

/** The Gmail address `client`'s credentials act as. */
export async function grantedEmail(client: OAuth2Client): Promise<string> {
  const { data } = await client.request({ url: PROFILE_URL });
  return Profile.parse(data).emailAddress;
}
