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

export const instructions =
  identityInstructions('Google account') +
  vocabularyInstructions({
    tools: 'title, parentId, pageSize',
    methods: 'fileId, addParents, driveId',
  }) +
  untrustedContentInstructions() +
  'Heed the hints: delete_file and empty_trash bypass the trash and are ' +
  'unrecoverable; trash_file and untrash_file are the reversible pair, and ' +
  'Drive purges trashed files after about 30 days. search_files speaks its ' +
  'own documented query terms (title, parentId, owner), which this server ' +
  'translates to REST v3 syntax. read_file_content serves text ' +
  'representations (Docs, Sheets, and Slides exports, and text-like blobs); ' +
  'download_file_content returns base64; upload_file_revision replaces blob content. ' +
  'All three refuse blobs over 25 MiB. create_file_from_path creates a file of any size from ' +
  'an absolute path on this server, and the call lasts as long as the upload. ' +
  "update_file_from_path replaces an existing blob's content the same way. " +
  'create_file converts text/plain to Google Docs and text/csv ' +
  'to Google Sheets unless disableConversionToGoogleType is set. Shared ' +
  'drives have their own methods (list_shared_drives through ' +
  'delete_shared_drive), distinct from file operations. get_file_permissions returns ' +
  'all pages with grant IDs. Use list_permissions for pagination and inheritance details. ' +
  'share_file notifies new email recipients and preserves stronger roles. ' +
  'Setting permissionId to anyoneWithLink grants public link access. Chat spaces are unsupported. ' +
  'create_permission emails users and groups by default. Anyone access can expose ' +
  'the file publicly. create_permission and update_permission can transfer ownership ' +
  'and demote the current owner. Serialize permission changes on the same file. ' +
  'export_file writes a Google Workspace document, exported to the MIME type ' +
  'requested, to an absolute savePath on this server and returns the path, MIME ' +
  'type, and size instead of content. download_file starts a long-running download ' +
  '(Google Vids video, blobs over 25 MiB, and earlier revisions of Docs and Sheets) ' +
  'and returns an operation: when done is true the content is already written to ' +
  'savePath; when it is false nothing is written, so wait and call get_operation ' +
  'with the returned name until done is true or an error is reported. ' +
  "A savePath never reaches the suite's " +
  'config directory; when GOOGLE_MCP_FILES_DIR is set, it must be inside it. ' +
  'The changes feed keeps no state here: get_start_page_token returns a page token ' +
  'for the caller to hold, and list_changes reads one page after a token. Follow ' +
  'nextPageToken, and save newStartPageToken only after consuming the final page. ' +
  'watch_changes and watch_file make Google POST to a public HTTPS address that the ' +
  'caller operates when the changes feed or one file changes; this server never ' +
  'receives or relays those notifications. A notification has no body: match its ' +
  'X-Goog-Channel-ID and X-Goog-Channel-Token headers to the channel, then read what ' +
  'changed with list_changes from your saved checkpoint. Channels expire (one hour ' +
  'unless expiration is set) and are not renewed, so open a replacement with a new ' +
  'channelId before the returned expiration, and end a channel with stop_channel ' +
  'using the returned id and resourceId.';
