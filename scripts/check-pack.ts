import { $ } from 'bun';
import { checkPacklist } from './packlist.js';

const errors = checkPacklist(await $`npm pack --dry-run --json`.json());
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
