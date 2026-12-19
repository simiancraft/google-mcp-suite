// usage: node 00457-2026-12-19-release-dry-run.mjs <checkout-dir> <notes-out.md>
// Feeds the head commit, plus the merge commit a merged pull request adds, to the two semantic-release
// plugins .releaserc.json configures for analysis and notes, with that file's own options.
// Nothing is tagged, pushed, or published: only the plugins' pure functions run.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const [dir, out] = process.argv.slice(2);
const git = (...a) => execFileSync('git', ['-C', dir, ...a]).toString();
const rc = JSON.parse(readFileSync(`${dir}/.releaserc.json`, 'utf8'));
const optionsOf = (name) => rc.plugins.find((p) => Array.isArray(p) && p[0] === name)[1];
const { analyzeCommits } = await import(`${dir}/node_modules/@semantic-release/commit-analyzer/index.js`);
const { generateNotes } = await import(`${dir}/node_modules/@semantic-release/release-notes-generator/index.js`);
const head = git('rev-parse', 'HEAD').trim();
const message = git('log', '-1', '--format=%B', head).trimEnd();
const [subject, ...rest] = message.split('\n');
const commit = (hash, msg) => ({ hash, commit: { long: hash, short: hash.slice(0, 7) }, message: msg, subject: msg.split('\n')[0], body: msg.split('\n').slice(1).join('\n'), committerDate: new Date().toISOString(), author: {}, committer: {}, gitTags: '' });
const commits = [
  commit('0'.repeat(40), 'Merge pull request #0 from simiancraft/fix/gmail-switch-eleven-ga-tools-303\n\nfeat(gmail)!: serve the eleven GA-named operations from the toolset'),
  commit(head, message),
];
const version = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')).version;
const logs = [];
const logger = { log: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')) };
const type = await analyzeCommits(optionsOf('@semantic-release/commit-analyzer'), { commits, logger, cwd: dir });
const [major] = version.split('.').map(Number);
const next = type === 'major' ? `${major + 1}.0.0` : `(not major: ${type})`;
const notes = await generateNotes(optionsOf('@semantic-release/release-notes-generator'), {
  commits, logger, cwd: dir,
  options: { repositoryUrl: 'https://github.com/simiancraft/google-mcp-suite.git' },
  lastRelease: { gitTag: `v${version}`, version, gitHead: git('rev-parse', 'HEAD~1').trim() },
  nextRelease: { gitTag: `v${next}`, version: next, gitHead: head },
});
writeFileSync(out, notes);
const footer = message.slice(message.indexOf('BREAKING CHANGE: ') + 'BREAKING CHANGE: '.length).trim();
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const section = notes.slice(notes.indexOf('BREAKING CHANGES'));
console.log(`head commit: ${head}`);
console.log(`subject: ${subject}`);
console.log(`last release (package.json): ${version}`);
console.log(`commit-analyzer release type: ${type}`);
console.log(`next version: ${next}`);
console.log(`notes have a BREAKING CHANGES section: ${notes.includes('BREAKING CHANGES')}`);
console.log(`footer length: ${footer.length} characters, ${footer.split('\n').length} lines`);
console.log(`whole footer present in the BREAKING CHANGES section (whitespace-insensitive): ${squash(section).includes(squash(footer))}`);
for (const name of ['get_message','get_draft','send_message','update_draft','update_label','create_filter','list_filters','trash_message','trash_thread','untrash_message','untrash_thread'])
  console.log(`  notes mention \`${name}\`: ${section.includes(`\`${name}\``)}`);
console.log(`notes mention displayName: ${section.includes('`displayName`')}`);
console.log('--- analyzer log ---');
console.log(logs.join('\n'));
