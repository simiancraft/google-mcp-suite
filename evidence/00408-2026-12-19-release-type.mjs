// Ask the repository's own commit-analyzer configuration what release the commits of this change cut.
// Usage (from the checkout): node release-type.mjs <base-ref> <head-ref>
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const [base, head] = process.argv.slice(2);
const require = createRequire(pathToFileURL(`${process.cwd()}/`));
const { analyzeCommits } = await import(pathToFileURL(require.resolve('@semantic-release/commit-analyzer')));
const [, config] = JSON.parse(readFileSync('.releaserc.json', 'utf8')).plugins.find(
  (plugin) => Array.isArray(plugin) && plugin[0] === '@semantic-release/commit-analyzer',
);
const log = execFileSync('git', ['log', '--no-merges', '--format=%H%x00%B%x01', `${base}..${head}`], { encoding: 'utf8' });
const commits = log.split('\x01').map((entry) => entry.trim()).filter(Boolean).map((entry) => {
  const [hash, message] = entry.split('\x00');
  return { hash, message: message.trim() };
});
const quiet = { log() {}, error() {}, warn() {}, success() {} };
for (const commit of commits) {
  const type = await analyzeCommits(config, { commits: [commit], logger: quiet, cwd: process.cwd() });
  console.log(`${commit.hash.slice(0, 7)}  ${String(type).padEnd(6)} ${commit.message.split('\n')[0]}`);
}
console.log(`together: ${await analyzeCommits(config, { commits, logger: quiet, cwd: process.cwd() })}`);
const chore = { hash: '0'.repeat(40), message: 'chore(suite): declare the MCP registry entry' };
console.log(`control, the same subject as a chore: ${await analyzeCommits(config, { commits: [chore], logger: quiet, cwd: process.cwd() })}`);
