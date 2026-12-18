import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Wraps `smimeInfo.insert`, named `add_*` under EXTENDING.md's REST `insert`
 * rule, as `add_acl_rule` is for `acl.insert`: an upload adds one more
 * configuration beside the address's existing ones.
 */
export const add_smime_info = gmailOperation({
  description:
    'Upload a base64url PKCS#12 certificate and private key for the primary address only; custom alias writes require gmail.settings.sharing. The key and password are never returned. Requires hosted S/MIME; see the server instructions.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.settings.sendAs.smimeInfo/insert',
  schema,
  handler,
});
