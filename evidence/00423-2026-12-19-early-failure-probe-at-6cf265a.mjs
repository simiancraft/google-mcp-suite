// Early source failure in saveContent: the stream errors before the writer has piped it.
// Usage: node early-failure-probe.mjs <scratch dir> <built checkout> [<another built checkout> ...]
// Each case runs in its own Node process against each checkout's dist/, so a process that Node
// ends on an unheard 'error' event is recorded as that case's exit status instead of ending the
// probe. Nothing here touches the network or any account; saveContent needs no credentials.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

const [scratch, ...checkouts] = process.argv.slice(2);
const tree = async (dir) => {
  const out = [];
  for (const entry of (await readdir(dir, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) out.push(`${entry.name}/`, ...(await tree(path.join(dir, entry.name))).map((n) => `${entry.name}/${n}`));
    else out.push(entry.name);
  }
  return out;
};
const drop = () => Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });

/** Each case: set up `dir`, run the built code, and report what happened as one JSON line. */
const CASES = {
  'next tick, parent directories missing (the review reproduction)': async ({ saveContent }, dir) => {
    const destination = path.join(dir, 'not', 'there', 'yet', 'out.pdf');
    const body = new PassThrough();
    const result = saveContent(destination, body, 'application/pdf');
    process.nextTick(() => body.destroy(drop()));
    return { destination, outcome: await settle(result), sourceDestroyed: body.destroyed };
  },
  'next tick, a file already at the destination': async ({ saveContent }, dir) => {
    const destination = path.join(dir, 'out.txt');
    await writeFile(destination, 'old');
    const body = new PassThrough();
    process.nextTick(() => body.destroy(drop()));
    const outcome = await settle(saveContent(destination, body, 'text/plain'));
    return { destination, outcome, destinationHolds: await readFile(destination, 'utf8'), sourceDestroyed: body.destroyed };
  },
  'destroyed in the same tick the writer takes the stream': async ({ saveContent }, dir) => {
    const destination = path.join(dir, 'out.txt');
    await writeFile(destination, 'old');
    const body = new PassThrough();
    const result = saveContent(destination, body, 'text/plain');
    body.destroy(drop());
    return { destination, outcome: await settle(result), destinationHolds: await readFile(destination, 'utf8') };
  },
  'after one chunk was queued, before anything was piped': async ({ saveContent }, dir) => {
    const destination = path.join(dir, 'out.txt');
    await writeFile(destination, 'old');
    const body = new PassThrough();
    body.write('the first bytes of the body');
    process.nextTick(() => body.destroy(drop()));
    const outcome = await settle(saveContent(destination, body, 'text/plain'));
    return { destination, outcome, destinationHolds: await readFile(destination, 'utf8') };
  },
  'through the built export_file handler: the body fails on the tick after files.export answers': async ({ handler }, dir) => {
    const savePath = path.join(dir, 'made-for-it', 'out.pdf');
    const calls = [];
    const drive = {
      files: {
        export: async (params, options) => {
          calls.push([params, options]);
          const body = new PassThrough();
          process.nextTick(() => body.destroy(drop()));
          return { data: body };
        },
      },
    };
    const outcome = await settle(handler(drive, { fileId: 'stub-file', mimeType: 'application/pdf', savePath }));
    return { destination: savePath, outcome, driveCalls: calls };
  },
  'a new PassThrough fed by another stream through pipe(), failed on the next tick (the construction the live pass uses)': async ({ saveContent }, dir) => {
    const destination = path.join(dir, 'not-there-yet', 'out.csv');
    const source = new PassThrough();
    source.write('bytes from the upstream body');
    const fresh = new PassThrough();
    source.pipe(fresh);
    const listeners = fresh.listenerCount('error');
    process.nextTick(() => {
      source.destroy();
      fresh.destroy(drop());
    });
    return { destination, outcome: await settle(saveContent(destination, fresh, 'text/csv')), errorListenersAtHandoff: listeners };
  },
  'the directory cannot be made, and the source fails while that is found out': async ({ saveContent }, dir) => {
    await writeFile(path.join(dir, 'file'), 'not a directory');
    const destination = path.join(dir, 'file', 'out.txt');
    const body = new PassThrough();
    process.nextTick(() => body.destroy(drop()));
    return { destination, outcome: await settle(saveContent(destination, body, 'text/plain')), sourceDestroyed: body.destroyed };
  },
  'control: the source fails after the pipeline has started (midstream)': async ({ saveContent }, dir) => {
    const destination = path.join(dir, 'out.txt');
    await writeFile(destination, 'old');
    const body = new PassThrough();
    body.write('x'.repeat(65536));
    setTimeout(() => body.destroy(drop()), 50);
    const outcome = await settle(saveContent(destination, body, 'text/plain'));
    return { destination, outcome, destinationHolds: await readFile(destination, 'utf8') };
  },
  'control: nothing fails': async ({ saveContent }, dir) => {
    const destination = path.join(dir, 'new', 'out.txt');
    const body = new PassThrough();
    process.nextTick(() => body.end('hello'));
    const outcome = await settle(saveContent(destination, body, 'text/plain'));
    return { destination, outcome, destinationHolds: await readFile(destination, 'utf8') };
  },
};
const settle = (promise) =>
  promise.then(
    (value) => ({ resolved: value }),
    (error) => ({ rejected: error.message, cause: error.cause?.message, causeCode: error.cause?.code }),
  );

// ---- child mode: one case against one checkout
if (scratch === '--case') {
  const [name, checkout, dir] = checkouts;
  const { saveContent } = await import(path.join(checkout, 'dist/drive/lib/save.js'));
  const { handler } = await import(path.join(checkout, 'dist/drive/methods/export_file/handler.js'));
  const report = await CASES[name]({ saveContent, handler }, dir);
  // One more turn of the event loop, so an 'error' nobody heard has had its chance to end the process.
  await new Promise((resolve) => setTimeout(resolve, 100));
  console.log(JSON.stringify(report));
  process.exit(0);
}

// ---- parent
const show = (text) => text.replaceAll(scratch, '<scratch>').replaceAll(os.homedir(), '~');
console.log('# saveContent and export_file when the source stream fails before it is piped');
console.log(`node: ${process.version}   date: ${new Date().toISOString()}`);
console.log('each case below is one Node process; "exit" is that process\'s exit status');
const summary = [];
for (const checkout of checkouts) {
  const head = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim();
  console.log(`\n## dist/ built from ${head}`);
  let n = 0;
  for (const name of Object.keys(CASES)) {
    n += 1;
    const dir = path.join(scratch, head.slice(0, 7), `case-${n}`);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    const child = spawnSync(process.execPath, [process.argv[1], '--case', name, checkout, dir], { encoding: 'utf8' });
    console.log(`\n### ${n}. ${name}`);
    console.log(`exit: ${child.status}${child.signal ? ` (signal ${child.signal})` : ''}`);
    let verdict;
    if (child.status === 0) {
      const report = JSON.parse(child.stdout.trim().split('\n').at(-1));
      const base = show(report.destination);
      console.log(`destination: ${base}`);
      if (report.outcome.resolved) console.log(`resolved: ${show(JSON.stringify(report.outcome.resolved))}`);
      else console.log(`rejected: ${show(report.outcome.rejected)}\n  cause: ${show(String(report.outcome.cause))}${report.outcome.causeCode ? ` (${report.outcome.causeCode})` : ''}`);
      if (report.destinationHolds !== undefined) console.log(`the destination holds: ${JSON.stringify(report.destinationHolds)}`);
      if (report.sourceDestroyed !== undefined) console.log(`the source stream is destroyed: ${report.sourceDestroyed}`);
      if (report.errorListenersAtHandoff !== undefined) console.log(`'error' listeners on the stream when the writer took it: ${report.errorListenersAtHandoff} (the one pipe() installs, which raises the error again when no other listener exists)`);
      if (report.driveCalls) console.log(`calls the handler made to Drive: ${JSON.stringify(report.driveCalls)}`);
      verdict = report.outcome.resolved ? 'resolved' : 'rejected';
    } else {
      const lines = child.stderr.split('\n').filter((line) => line.trim() !== '');
      const at = lines.findIndex((line) => /Unhandled 'error' event|^Error: /.test(line));
      console.log('the process ended without settling the call; stderr:');
      for (const line of lines.slice(Math.max(at - 1, 0), at + 4)) console.log(`  | ${show(line)}`);
      verdict = /Unhandled 'error' event/.test(child.stderr) ? "process ended: Unhandled 'error' event" : 'process ended';
    }
    const left = await tree(dir);
    console.log(`the case's directory afterwards: ${JSON.stringify(left)}`);
    console.log(`.part files left: ${left.filter((entry) => entry.endsWith('.part')).length}`);
    summary.push([head.slice(0, 7), n, child.status, verdict, name]);
  }
}
console.log('\n## Summary');
console.log('built from  case  exit  outcome');
for (const [head, n, status, verdict, name] of summary) console.log(`${head}     ${n}     ${status}     ${verdict.padEnd(40)} ${name}`);
await rm(scratch, { recursive: true, force: true });
