// The last step of `bun run capabilities`: rewrite every marked operation
// count in the front-door and service documents from the live registries. A
// script beside its data (`counts.ts`), so the test can import the data
// without running the write.
import { fileURLToPath } from 'node:url';
import { writeCounts } from '../lib/capabilities.js';
import { counts, documents } from './counts.js';

writeCounts(fileURLToPath(new URL('../..', import.meta.url)), documents, counts);
