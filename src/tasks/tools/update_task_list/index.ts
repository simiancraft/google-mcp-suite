import { tasksOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const update_task_list = tasksOperation({
  description: 'Rename a task list by REST ID or ~default and return its actual REST ID.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/tasks/reference/mcp/tools_list/update_task_list',
  schema,
  handler,
});
