import { describe } from 'bun:test';
import { pinOperationSurface } from '../lib/testing/surface-pins.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';
import { tools } from './tools/registry.js';

describe('slides operations', () => {
  pinOperationSurface({
    moduleUrl: import.meta.url,
    capabilitiesTitle: 'Slides capabilities',
    instructions,
    groups: [
      { kind: 'MCP Tool', operations: tools },
      { kind: 'REST Method', operations: methods },
    ],
    toolSourcePrefix:
      'https://developers.google.com/workspace/slides/api/reference/mcp/tools_list/',
    methodSourcePrefix: 'https://developers.google.com/workspace/slides/api/reference/rest/v1/',
    counts: { tools: 4, methods: 1 },
    readOnly: ['read_presentation', 'read_slide_page', 'read_slide_page_thumbnail'],
    destructive: ['update_presentation'],
    openWorld: ['update_presentation'],
    nonIdempotent: ['update_presentation', 'create_presentation'],
    openInputs: {
      'update_presentation.properties.requests.items':
        "Google's served schema types each request as an open Struct, and the handler forwards the list unchanged.",
    },
  });
});
