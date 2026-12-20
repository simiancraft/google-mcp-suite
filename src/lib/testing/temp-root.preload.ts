import { afterAll } from 'bun:test';
import { closeTempRoot, openTempRoot } from './temp-root.js';

// Preloaded by bunfig.toml ahead of every test file. Bun runs a preload's
// afterAll once, after the last file, so the run fails when any test left an
// entry under os.tmpdir().
const root = openTempRoot();
afterAll(() => closeTempRoot(root));
