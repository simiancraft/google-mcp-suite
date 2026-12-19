import { tasksOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_tasks = tasksOperation({
  description:
    'List tasks with REST IDs from one task list or all lists, filtered by completion state, deletion, and scheduled or completed day. Starred filtering is not supported. Repeat the request with nextPageToken as pageToken until it is absent.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/tasks/reference/mcp/tools_list/list_tasks',
  schema,
  handler,
});
