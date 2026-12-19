import { tasksOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const list_task_lists = tasksOperation({
  description: 'List task lists with REST IDs. Increase pageSize if hasMoreItems is true.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/tasks/reference/mcp/tools_list/list_task_lists',
  schema,
  handler,
});
