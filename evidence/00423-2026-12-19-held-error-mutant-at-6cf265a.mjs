// The surviving mutant "saveContent hears a source error while the directory is made, and does
// not throw it", run under Node beside the unmodified build, to see whether anything observable
// differs. Usage: node held-error-mutant.mjs <checkout with dist built>
// It writes one extra file into dist/drive/lib (the built writer without the throw) and removes it.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

const [checkout] = process.argv.slice(2);
const built = path.join(checkout, 'dist/drive/lib/save.js');
const mutant = path.join(checkout, 'dist/drive/lib/save-without-the-throw.js');
const source = await readFile(built, 'utf8');
const line = /\n\s*if \(early\)\s*\n?\s*throw early\.error;/;
if (!line.test(source)) throw new Error('the built writer has no "if (early) throw early.error"');
await writeFile(mutant, source.replace(line, ''));
const RUNS = 300;
async function tally(file) {
  const { saveContent } = await import(file);
  const seen = {};
  for (let i = 0; i < RUNS; i++) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'held-error-'));
    const destination = path.join(dir, 'out.txt');
    await writeFile(destination, 'old');
    const body = new PassThrough();
    process.nextTick(() => body.destroy(new Error('socket hang up')));
    const outcome = await saveContent(destination, body, 'text/plain').then(
      () => 'resolved',
      (error) => `rejected: ${error.message.replace(dir, '<dir>')}`,
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    const names = (await readdir(dir)).map((name) => (name.endsWith('.part') ? '<a .part file>' : name));
    const key = `${outcome} | the destination holds ${JSON.stringify(await readFile(destination, 'utf8'))} | the directory holds ${JSON.stringify(names)}`;
    seen[key] = (seen[key] ?? 0) + 1;
    await rm(dir, { recursive: true, force: true });
  }
  return seen;
}
try {
  console.log('# The held-error mutant beside the unmodified writer, under Node');
  console.log(`head: ${execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim()}   node: ${process.version}   date: ${new Date().toISOString()}`);
  console.log(`each build: ${RUNS} runs of a PassThrough destroyed with an error on the next tick, onto a destination holding "old"`);
  for (const [label, file] of [['unmodified dist/drive/lib/save.js', built], ['the same file without "if (early) throw early.error"', mutant]]) {
    console.log(`\n## ${label}`);
    for (const [key, count] of Object.entries(await tally(file))) console.log(`${count} of ${RUNS}: ${key}`);
  }
} finally {
  await rm(mutant, { force: true });
  console.log(`\nthe extra file was removed from dist: ${!(await readdir(path.dirname(mutant))).includes(path.basename(mutant))}`);
}
