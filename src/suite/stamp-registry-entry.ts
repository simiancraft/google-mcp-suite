// The npm `version` lifecycle script. A release bumps package.json with
// `npm version` (@semantic-release/npm), which runs this next: server.json takes
// the same version, and the release commit carries both files.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pkg from '../../package.json' with { type: 'json' };
import { stampVersion } from './registry-entry.js';

const file = fileURLToPath(new URL('../../server.json', import.meta.url));
writeFileSync(file, stampVersion(readFileSync(file, 'utf8'), pkg.version));
