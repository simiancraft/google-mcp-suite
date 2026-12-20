/**
 * Served in the MCP initialize result; see `ServerOptions.instructions` in
 * src/lib/server.ts. A standalone module so tests can pin the content without
 * booting the server (index.ts's import side effect is `await server()`).
 */
import {
  identityInstructions,
  untrustedContentInstructions,
  vocabularyInstructions,
} from '../lib/instructions.js';
import { capLabel } from '../lib/limits.js';
import { MAX_MESSAGE_BYTES } from './lib/limits.js';

export const instructions =
  identityInstructions('Gmail account') +
  vocabularyInstructions() +
  untrustedContentInstructions() +
  'Heed the hints: sends are irreversible and reach external recipients; ' +
  'permanent deletes bypass the trash entirely (trash_* and untrash_* are ' +
  'the reversible pair, and Gmail purges trashed mail after about 30 days); ' +
  'create_filter installs a standing rule that keeps acting on future mail. ' +
  'get_message and get_draft return plain text by default; request ' +
  'FULL_CONTENT for htmlBody. ' +
  'For create_draft and send_message, body alone also derives an HTML ' +
  'alternative; htmlBody overrides that alternative. Set includeSignature ' +
  'to true in either to append the Gmail web signature to the HTML only. ' +
  'send_message with draftId sends that draft unchanged. ' +
  'update_draft keeps the recipients, subject, and bodies it is not given; ' +
  'supplying only one of body and htmlBody clears the other, and omitting ' +
  'attachments removes the files on the draft. ' +
  'A vacation responder auto-replies to real senders once enabled. ' +
  'update_vacation, update_imap, update_pop, and update_language are PUTs; ' +
  'read the current value first and send every field you want kept. ' +
  'Enabling POP or IMAP opens the mailbox to other clients; update_imap ' +
  'with expungeBehavior deleteForever and update_pop with disposition ' +
  "trash delete mail on those clients' future actions. " +
  'Sending identity updates change only the primary address display name, ' +
  'Reply-To address, HTML signature, or default From selection; custom ' +
  'alias changes and SMTP relay configuration require delegated service ' +
  'accounts. ' +
  'Forwarding address reads show destinations that may receive account mail ' +
  'without enabling forwarding; creating or removing destinations and ' +
  'managing delegates are unavailable under user OAuth. ' +
  'Start history reads with historyId from get_profile, a message, a ' +
  'thread, or a completed history response; a 404 requires a full resync. ' +
  'Message insert and import store unsent mail and can create duplicates; ' +
  'import can add calendar meetings, and deleted stores only in Workspace ' +
  'Vault. ' +
  'Hosted S/MIME and client-side encryption require administrator ' +
  'enablement and specific Workspace editions; self-managed CSE also ' +
  'requires hardware key encryption, and S/MIME writes support only the ' +
  'primary address. ' +
  'Attachment bytes are returned base64url-encoded in JSON. ' +
  'Attachments take base64 content, up to 25 MiB combined before encoding; ' +
  'only create_draft also accepts local file paths in the same array. ' +
  'For inline images, set inline to true and use cid:attN in htmlBody, ' +
  'counting all attachments from zero; outside create_draft, every other ' +
  'img tag is dropped from htmlBody. ' +
  "Attachment paths, download_attachment's savePath, and the path of " +
  "insert_message and import_message never reach the suite's config " +
  'directory; when GOOGLE_MCP_FILES_DIR is set, they must be inside it. ' +
  `Compose uploads RFC 822 media; the complete MIME-encoded message, including headers, bodies, and attachments, is capped at ${capLabel(MAX_MESSAGE_BYTES)}.`;
