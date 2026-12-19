// Cost of the send_message mention guard (assertMentions in src/chat/lib/send.ts) on adversarial text.
// Usage: <bun|node> guard-cost.mjs <repo-root>   (after `bun install --frozen-lockfile && bun run build`)
// Each cell is one cold call in its own child process (so a slow cell cannot warm or stall another),
// killed after LIMIT_MS. Nothing here touches the network or a Google account.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIMIT_MS = 120_000;
const SIZES = [125_000, 250_000, 500_000, 1_000_000];
const fill = (unit, size) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
const after = (head, unit, size) => (head + fill(unit, size)).slice(0, size);
const TEN_OPEN = '<chat-user '.repeat(10);
const ELEVEN_CLOSED = Array.from({ length: 11 }, (_, i) => `<chat-user data-user="users/${i + 1}"> `).join('');
const SHAPES = [
  ['"<chat-user " repeated, never closed', (n) => fill('<chat-user ', n)],
  ['"<CHAT-USER\\t" repeated, never closed', (n) => fill('<CHAT-USER\t', n)],
  ['"<users/" repeated, never closed', (n) => fill('<users/', n)],
  ['"<users/x" repeated, never closed', (n) => fill('<users/x', n)],
  ['"<users/al" repeated, never closed', (n) => fill('<users/al', n)],
  ['"<users/all" repeated, never closed', (n) => fill('<users/all', n)],
  ['"<" repeated', (n) => fill('<', n)],
  ['"@al" repeated', (n) => fill('@al', n)],
  ['"@all-" repeated', (n) => fill('@all-', n)],
  ['"a@all" repeated', (n) => fill('a@all', n)],
  ['one "<chat-user " then "a" repeated', (n) => after('<chat-user ', 'a', n)],
  ['ten "<chat-user " then "users/al" repeated', (n) => after(TEN_OPEN, 'users/al', n)],
  ['ten "<chat-user " then "users/all." repeated', (n) => after(TEN_OPEN, 'users/all.', n)],
  ['ten "<chat-user " then "users/all" repeated (each followed by a word character)', (n) => after(TEN_OPEN, 'users/all', n)],
  ['ten "<chat-user " then "<users/" repeated', (n) => after(TEN_OPEN, '<users/', n)],
  ['ten "<chat-user " then "<users/x<" repeated', (n) => after(TEN_OPEN, '<users/x<', n)],
  ['eleven closed chat-user mentions then "<chat-user " repeated', (n) => after(ELEVEN_CLOSED, '<chat-user ', n)],
  ['one "<users/" then "a" repeated, never closed', (n) => after('<users/', 'a', n)],
];

if (process.argv[2] === '--cell') {
  const [, , , root, shape, size] = process.argv;
  const { assertMentions } = await import(`${resolve(root)}/dist/chat/lib/send.js`);
  const text = SHAPES[Number(shape)][1](Number(size));
  const started = performance.now();
  let outcome = 'passes the guard';
  try {
    assertMentions(text);
  } catch (error) {
    outcome = `refused: ${error.message}`;
  }
  console.log(JSON.stringify({ outcome, ms: performance.now() - started, length: text.length }));
} else {
  const root = resolve(process.argv[2] ?? '.');
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  const runtime = process.versions.bun ? `bun ${process.versions.bun}` : `node ${process.versions.node}`;
  console.log('# Cost of assertMentions (dist/chat/lib/send.js) on adversarial text');
  console.log(`head: ${head}`);
  console.log(`runtime: ${runtime}`);
  console.log(`date (UTC): ${new Date().toISOString()}`);
  console.log(`one cold call per cell, each in its own process; wall-clock milliseconds; a cell is killed after ${LIMIT_MS / 1000} s`);
  console.log();
  console.log(`| Text of the given length | Outcome at 1,000,000 | ${SIZES.map((n) => `${n.toLocaleString('en-US')} chars`).join(' | ')} |`);
  console.log(`|---|---|${SIZES.map(() => '---:').join('|')}|`);
  let worst = 0;
  for (const [index, [label]] of SHAPES.entries()) {
    const cells = [];
    let outcome = '';
    for (const size of SIZES) {
      const done = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--cell', root, String(index), String(size)], {
        encoding: 'utf8',
        timeout: LIMIT_MS,
      });
      if (done.error || done.status !== 0) {
        cells.push(`> ${LIMIT_MS / 1000} s (killed)`);
        outcome = 'not reached';
        worst = Math.max(worst, LIMIT_MS);
        continue;
      }
      const cell = JSON.parse(done.stdout);
      if (cell.length !== size) throw new Error(`shape ${index} built ${cell.length} characters, not ${size}`);
      cells.push(`${cell.ms < 10 ? cell.ms.toFixed(1) : Math.round(cell.ms).toLocaleString('en-US')} ms`);
      outcome = cell.outcome;
      worst = Math.max(worst, cell.ms);
    }
    console.log(`| ${label} | ${outcome} | ${cells.join(' | ')} |`);
  }
  console.log();
  console.log(`slowest cell: ${worst >= LIMIT_MS ? `> ${LIMIT_MS / 1000} s (killed)` : `${Math.round(worst).toLocaleString('en-US')} ms`}`);
}
