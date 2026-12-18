// The build's last step (`bun run build`): mark every bin in package.json's
// `bin` map executable. A script rather than a shell `chmod`, so the build
// needs no POSIX shell builtin and cannot drift from the bin map.
import { fileURLToPath } from 'node:url';
import pkg from '../../package.json' with { type: 'json' };
import { markBinsExecutable } from './bins.js';

markBinsExecutable(pkg.bin, fileURLToPath(new URL('../..', import.meta.url)));
