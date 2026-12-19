// Differential check of the send_message mention guard: every input in a fixed, enumerated corpus is
// given to assertMentions from two builds, and the outcomes are compared.
// Usage: <bun|node> guard-diff.mjs <old-repo-root> <new-repo-root>   (both built with `bun run build`)
// The corpus is deterministic (no randomness). Nothing here touches the network or a Google account.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const [oldRoot, newRoot] = [process.argv[2], process.argv[3]].map((p) => resolve(p));
const load = async (root) => (await import(`${root}/dist/chat/lib/send.js`)).assertMentions;
const [oldGuard, newGuard] = [await load(oldRoot), await load(newRoot)];
const sha = (root) => spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();

const TOKENS = ['<chat-user ', '<chat-user', '<chat-user data-user="users/1">', '<users/', '<users/1>', '<users/all>', 'users/all', '@all', '<', '>', ' ', 'a', '"'];
const repeat = (unit, count) => Array.from({ length: count }, () => unit).join(' ');
const AMPLIFIERS = [
  repeat('<users/1>', 10),
  repeat('<users/1>', 11),
  repeat('<chat-user data-user="users/1">', 10),
  repeat('<chat-user data-user="users/1">', 11),
  repeat('<users/a<b>', 11),
  `${repeat('<users/a<b>', 10)} <users/1>`,
  `${repeat('<users/1>', 5)} ${repeat('<chat-user data-user="users/1">', 5)}`,
  `${repeat('<users/1>', 5)} ${repeat('<chat-user data-user="users/1">', 6)}`,
  `<users/x${'<chat-user'.repeat(10)}>`,
  `<users/x${'<chat-user'.repeat(11)}>`,
];

function* sequences(maxLength) {
  const walk = function* (prefix, depth) {
    if (depth > 0) yield prefix;
    if (depth === maxLength) return;
    for (const token of TOKENS) yield* walk(prefix + token, depth + 1);
  };
  yield* walk('', 0);
}
function* candidates() {
  yield* sequences(5);
  for (const text of sequences(3)) {
    for (const amplifier of AMPLIFIERS) {
      yield `${amplifier} ${text}`;
      yield `${text} ${amplifier}`;
    }
  }
}
// Two token sequences can spell the same text ("<" + "users/all" + ">" is "<users/all>"); each text is checked once.
function* corpus() {
  const seen = new Set();
  for (const text of candidates()) {
    if (seen.has(text)) continue;
    seen.add(text);
    yield text;
  }
}

const outcome = (guard, text) => {
  try {
    guard(text);
    return 'sent';
  } catch (error) {
    if (error.message === 'messageText must not mention all users') return 'refused: all users';
    if (error.message === 'messageText allows at most 10 mentions') return 'refused: over 10 mentions';
    throw error;
  }
};
// A users token with a "<" between "<users/" and its ">": the old pattern counted it as one mention.
const ANGLE_IN_TOKEN = /<users\/[^>\s]*<[^>\s]*>/i;

const OUTCOMES = ['sent', 'refused: all users', 'refused: over 10 mentions'];
const cells = new Map();
let total = 0;
let unexplained = 0;
const reasons = { 'precedence only (no "<" inside a users token)': 0, 'a users token with "<" before its ">"': 0 };
for (const text of corpus()) {
  total += 1;
  const before = outcome(oldGuard, text);
  const after = outcome(newGuard, text);
  const key = `${before} -> ${after}`;
  const cell = cells.get(key) ?? { count: 0, examples: [] };
  cell.count += 1;
  if (cell.examples.length < 4 || text.length < cell.examples[cell.examples.length - 1].length) {
    cell.examples.push(text);
    cell.examples.sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
    cell.examples.length = Math.min(cell.examples.length, 4);
  }
  cells.set(key, cell);
  if (before !== after) {
    if (ANGLE_IN_TOKEN.test(text)) reasons['a users token with "<" before its ">"'] += 1;
    else if (before === 'refused: all users' && after === 'refused: over 10 mentions') reasons['precedence only (no "<" inside a users token)'] += 1;
    else unexplained += 1;
  }
}

console.log('# Differential check of assertMentions (dist/chat/lib/send.js): old build against new build');
console.log(`old: ${sha(oldRoot)}`);
console.log(`new: ${sha(newRoot)}`);
console.log(`runtime: ${process.versions.bun ? `bun ${process.versions.bun}` : `node ${process.versions.node}`}`);
console.log(`date (UTC): ${new Date().toISOString()}`);
console.log(`corpus: ${total.toLocaleString('en-US')} distinct inputs: every sequence of 1 to 5 of the ${TOKENS.length} tokens below, plus every sequence of 1 to 3 tokens with each of ${AMPLIFIERS.length} runs of mentions before it and after it`);
console.log(`tokens: ${JSON.stringify(TOKENS)}`);
console.log('runs of mentions:');
for (const amplifier of AMPLIFIERS) console.log(`  ${JSON.stringify(amplifier)}`);
console.log();
console.log('## Outcome at the old build -> outcome at the new build');
console.log('| Old build | New build | Inputs |');
console.log('|---|---|---:|');
for (const before of OUTCOMES)
  for (const after of OUTCOMES) console.log(`| ${before} | ${after} | ${(cells.get(`${before} -> ${after}`)?.count ?? 0).toLocaleString('en-US')} |`);
console.log();
const changed = [...cells].filter(([key]) => key.split(' -> ')[0] !== key.split(' -> ')[1]);
console.log(`inputs whose outcome changed: ${changed.reduce((sum, [, cell]) => sum + cell.count, 0).toLocaleString('en-US')}`);
for (const [reason, count] of Object.entries(reasons)) console.log(`  explained by ${reason}: ${count.toLocaleString('en-US')}`);
console.log(`  explained by neither: ${unexplained.toLocaleString('en-US')}`);
console.log(`inputs refused for all users at the old build and sent at the new build: ${(cells.get('refused: all users -> sent')?.count ?? 0).toLocaleString('en-US')}`);
console.log();
console.log('## Shortest examples of each changed outcome');
for (const [key, cell] of changed) {
  console.log(`### ${key} (${cell.count.toLocaleString('en-US')})`);
  for (const example of cell.examples) console.log(`  ${JSON.stringify(example)}`);
}
