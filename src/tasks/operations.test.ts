import { describe } from 'bun:test';
import { pinOperationSurface } from '../lib/testing/surface-pins.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';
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
    counts: { tools: 1, methods: 0 },
    readOnly: ['list_task_lists'],
    destructive: [],
    openWorld: [],
    nonIdempotent: [],
  });
});
