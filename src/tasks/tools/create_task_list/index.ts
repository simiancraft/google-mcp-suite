import { tasksOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const create_task_list = tasksOperation({
  description: 'Create a task list and return its REST ID.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/tasks/reference/mcp/tools_list/create_task_list',
  schema,
  handler,
});
