import { describe } from 'bun:test';
import { pinOperationSurface } from '../lib/testing/surface-pins.js';
import { instructions } from './instructions.js';
import { methods } from './methods/registry.js';

describe('photos operations', () => {
  pinOperationSurface({
    moduleUrl: import.meta.url,
    capabilitiesTitle: 'Photos capabilities',
    instructions,
    groups: [{ kind: 'REST Method', operations: methods }],
    methodSourcePrefix: 'https://developers.google.com/photos/picker/reference/rest/v1/',
    counts: { methods: 2 },
    readOnly: ['get_session'],
    destructive: [],
    openWorld: [],
    nonIdempotent: ['create_picker_session'],
  });
});
