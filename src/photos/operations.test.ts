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
    methodSourcePrefix: 'https://developers.google.com/photos/picker/',
    counts: { methods: 4 },
    readOnly: ['download_media_item', 'get_session', 'list_picked_media_items'],
    destructive: [],
    openWorld: [],
    nonIdempotent: ['create_picker_session'],
  });
});
