import { gmailOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_drafts = gmailOperation({
  description:
    'List draft metadata with optional Gmail query filtering. Request DRAFT_VIEW_FULL for subjects and bodies.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/gmail/api/reference/mcp/tools_list/list_drafts',
  schema,
  handler,
});
