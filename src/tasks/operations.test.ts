import { describe, expect, it } from 'bun:test';
import { toolDefinitions } from '../lib/server.js';
import { pinOperationSurface } from '../lib/testing/surface-pins.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';
import { service } from './service.js';
import { tools } from './tools/registry.js';

describe('tasks operations', () => {
  pinOperationSurface({
    moduleUrl: import.meta.url,
    capabilitiesTitle: 'Tasks capabilities',
    instructions,
    groups: [
      { kind: 'MCP Tool', operations: tools },
      { kind: 'REST Method', operations: methods },
    ],
    toolSourcePrefix: 'https://developers.google.com/workspace/tasks/reference/mcp/tools_list/',
    methodSourcePrefix: 'https://developers.google.com/workspace/tasks/reference/rest/v1/',
    counts: { tools: 5, methods: 0 },
    readOnly: ['list_task_lists', 'list_tasks', 'get_task'],
    destructive: [],
    openWorld: [],
    nonIdempotent: ['create_task_list'],
  });
});

it('publishes the registered names and hints in tools/list', () => {
  const definitions = toolDefinitions(service.operations);
  expect(
    Object.fromEntries(definitions.map(({ name, annotations }) => [name, annotations])),
  ).toEqual(
    Object.fromEntries(
      Object.entries({ ...tools, ...methods }).map(([name, op]) => [name, op.annotations]),
    ),
  );
});
