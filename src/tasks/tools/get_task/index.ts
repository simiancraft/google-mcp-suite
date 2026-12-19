import { tasksOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

export const get_task = tasksOperation({
  description:
    'Get one task by REST ID, searching every task list. Unlike list_tasks, completed and deleted tasks are always returned. Fails if the ID is not found or matches more than one task.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/tasks/reference/mcp/tools_list/get_task',
  schema,
  handler,
});
