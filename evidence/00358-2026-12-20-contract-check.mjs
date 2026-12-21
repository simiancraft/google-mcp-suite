// Compare the listed upload_media and download_media with Google's Chat v1
// discovery document. Usage: node contract-check.mjs <repo-root> <discovery.json>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, discoveryFile] = process.argv.slice(2);
const dist = (file) => import(pathToFileURL(join(root, 'dist', file)).href);
const { toolDefinitions } = await dist('lib/server.js');
const { service } = await dist('chat/service.js');
const { SCOPES } = await dist('auth/config.js');
const { MAX_MEDIA_BYTES } = await dist('chat/lib/limits.js');
const { MAX_DOWNLOAD_BYTES } = await dist('lib/limits.js');
const discovery = JSON.parse(readFileSync(discoveryFile, 'utf8'));
const tools = Object.fromEntries(toolDefinitions(service.operations).map((t) => [t.name, t]));
const { upload, download } = discovery.resources.media.methods;
const SOURCE = 'com.simiancraft.google-mcp/source';
const REF = 'https://developers.google.com/workspace/chat/api/reference/rest/v1/media/';
const CHAT_MESSAGES = 'https://www.googleapis.com/auth/chat.messages';

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keys = (o) => Object.keys(o).sort();

console.log(`discovery: ${discovery.name} ${discovery.version}, revision ${discovery.revision}`);
const up = tools.upload_media;
const down = tools.download_media;
check('upload_media and download_media are listed', Boolean(up && down));
check('upload_media source link is the media.upload reference page', up._meta[SOURCE] === `${REF}upload`);
check('download_media source link is the media.download reference page', down._meta[SOURCE] === `${REF}download`);
check('discovery ids are chat.media.upload and chat.media.download', upload.id === 'chat.media.upload' && download.id === 'chat.media.download');

check('upload path parameter is `parent`, required', same(upload.parameterOrder, ['parent']) && up.inputSchema.required.includes('parent'));
check('upload `parent` pattern equals discovery', up.inputSchema.properties.parent.pattern.replaceAll('\\/', '/') === upload.parameters.parent.pattern,
  `${upload.parameters.parent.pattern}`);
const request = discovery.schemas[upload.request.$ref];
check('upload request body fields are all inputs (`filename`)', keys(request.properties).every((k) => k in up.inputSchema.properties), keys(request.properties).join(', '));
check('`filename` is required, as the REST field says', request.properties.filename.description.startsWith('Required.') && up.inputSchema.required.includes('filename'));
check('inputs beyond REST are the transport only', same(keys(up.inputSchema.properties).filter((k) => k !== 'parent' && !(k in request.properties)), ['base64Content', 'mimeType', 'path']));
check('upload input is strict', up.inputSchema.additionalProperties === false);
const response = discovery.schemas[upload.response.$ref];
check('upload output fields equal UploadAttachmentResponse', same(keys(up.outputSchema.properties), keys(response.properties)), keys(response.properties).join(', '));
const dataRef = discovery.schemas[response.properties.attachmentDataRef.$ref];
check('attachmentDataRef fields equal AttachmentDataRef', same(keys(up.outputSchema.properties.attachmentDataRef.properties), keys(dataRef.properties)), keys(dataRef.properties).join(', '));
check('MAX_MEDIA_BYTES equals discovery mediaUpload.maxSize', String(MAX_MEDIA_BYTES) === upload.mediaUpload.maxSize, upload.mediaUpload.maxSize);
check('inline cap is the shared 25 MiB', MAX_DOWNLOAD_BYTES === 25 * 1024 * 1024);
check('discovery accepts any media type on upload', same(upload.mediaUpload.accept, ['*/*']));
check('simple upload path is the one the client posts to', upload.mediaUpload.protocols.simple.path === '/upload/v1/{+parent}/attachments:upload');

check('download path parameter is `resourceName`, required', same(download.parameterOrder, ['resourceName']) && down.inputSchema.required.includes('resourceName'));
check('download path is v1/media/{+resourceName} and supports media download', download.path === 'v1/media/{+resourceName}' && download.supportsMediaDownload === true);
check('download inputs are resourceName plus the transport only', same(keys(down.inputSchema.properties), ['resourceName', 'savePath']));
check('download input is strict', down.inputSchema.additionalProperties === false);

check('chat.messages authorizes media.upload', upload.scopes.includes(CHAT_MESSAGES), upload.scopes.map((s) => s.split('/').pop()).join(', '));
check('chat.messages authorizes media.download', download.scopes.includes(CHAT_MESSAGES), download.scopes.map((s) => s.split('/').pop()).join(', '));
check('the shared scope union requests chat.messages', SCOPES.includes(CHAT_MESSAGES));

const hints = (t) => [t.annotations.readOnlyHint, t.annotations.destructiveHint, t.annotations.idempotentHint, t.annotations.openWorldHint];
check('upload_media hints: not read-only, not destructive, not idempotent, closed-world', same(hints(up), [false, false, false, false]));
check('download_media hints: read-only, not destructive, idempotent, closed-world', same(hints(down), [true, false, true, false]));
const names = keys(discovery.resources.spaces.resources.messages.resources.attachments.methods);
check('spaces.messages.attachments.get exists upstream and is not exposed', same(names, ['get']) && !Object.keys(tools).some((n) => /attachment/.test(n)), `listed: ${Object.keys(tools).join(', ')}`);

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
