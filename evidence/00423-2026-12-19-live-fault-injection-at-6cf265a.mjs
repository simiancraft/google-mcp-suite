// Fault injection for export_file against Drive's real export stream.
// Usage: node live-fault-injection.mjs <checkout with dist built and dependencies installed> <scratch dir>
// Needs a test account authorized under the label "agents".
// The built handler (dist/drive/methods/export_file/handler.js) runs unchanged with the real
// Drive client. The script stands between the two only to watch the stream or to break it;
// every byte that reaches the handler is one Drive sent. Lines marked [injected] are the only
// interference. Every Drive fixture is made by this pass and removed by it.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, lstat, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough, Transform } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';

const [worktree, workdir, childMode, childFileId, childSavePath, childVariant] = process.argv.slice(2);
process.env.GOOGLE_MCP_ACCOUNT = 'agents';
const { handler } = await import(path.join(worktree, 'dist/drive/methods/export_file/handler.js'));
const { authorizedClient } = await import(path.join(worktree, 'dist/auth/oauth.js'));
const driveModule = await import(path.join(worktree, 'node_modules/@googleapis/drive/build/index.js'));
const drive = (driveModule.drive ?? driveModule.default.drive)({ version: 'v3', auth: await authorizedClient('agents') });

const say = (...lines) => console.log(lines.join('\n').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>').replaceAll(os.homedir(), '~'));
const md5 = (bytes) => createHash('md5').update(bytes).digest('hex');
const exists = (p) => lstat(p).then(() => true, () => false);
const failures = [];
const check = (label, ok, detail = '') => {
  say(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};

/** The real client, with `through(stream)` placed between Drive's response body and the handler. */
function standingBetween(through, log = say) {
  return {
    files: {
      export: async (params, options) => {
        log(`  handler -> Drive: files.export ${JSON.stringify(params)} ${JSON.stringify(options)}`);
        const res = await drive.files.export(params, options);
        log(`  Drive -> handler: ${res.status}, content-type ${res.headers.get?.('content-type') ?? res.headers['content-type']}, content-length ${res.headers.get?.('content-length') ?? res.headers['content-length'] ?? '(none; chunked)'}`);
        return { ...res, data: through(res.data) };
      },
    },
  };
}
/** Passes every chunk on, `delayMs` apart, and calls `onChunk(total)` after each. */
const watch = (onChunk, delayMs = 0) => (body) =>
  body.pipe(
    new Transform({
      transform(chunk, _encoding, done) {
        this.total = (this.total ?? 0) + chunk.length;
        this.count = (this.count ?? 0) + 1;
        Promise.resolve(onChunk(this.total, this.count, chunk.length)).then(() => (delayMs ? sleep(delayMs) : undefined)).then(() => done(null, chunk));
      },
    }),
  );
/** Passes chunks on until `limit` bytes have gone by, then fails the stream as a dropped connection does. */
const cutAfter = (limit, seen) => (body) => {
  const cut = new Transform({
    transform(chunk, _encoding, done) {
      this.total = (this.total ?? 0) + chunk.length;
      seen.bytes = this.total;
      if (this.total >= limit) {
        body.destroy();
        done(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
      } else done(null, chunk);
    },
  });
  return body.pipe(cut);
};

/** Drive's own body object, failed on the tick after files.export answers, before the handler's writer has piped it. */
const failOwnBody = (seen) => (body) => {
  seen.body = `${body.constructor.name} with ${body.listenerCount('error')} 'error' listener(s) when the handler receives it`;
  process.nextTick(() => body.destroy(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })));
  return body;
};
/** Drive's body fed through a new stream nothing else listens to, which fails on the same tick. */
const failFreshStream = (seen) => (body) => {
  const fresh = new PassThrough();
  body.pipe(fresh);
  seen.body = `a new PassThrough fed by Drive's ${body.constructor.name}, with ${fresh.listenerCount('error')} 'error' listener(s) when the handler receives it`;
  process.nextTick(() => {
    body.destroy();
    fresh.destroy(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
  });
  return fresh;
};

// ---- child mode: one export whose body fails before it is piped; reports the outcome as one JSON line
if (childMode === '--early') {
  const seen = {};
  const through = childVariant === 'own' ? failOwnBody(seen) : failFreshStream(seen);
  const outcome = await handler(standingBetween(through, () => {}), { fileId: childFileId, mimeType: 'text/csv', savePath: childSavePath }).then(
    (receipt) => ({ receipt }),
    (error) => ({ threw: error.message, cause: error.cause?.message }),
  );
  // One more turn of the event loop, so an 'error' nobody heard has had its chance to end the process.
  await sleep(200);
  console.log(JSON.stringify({ ...outcome, body: seen.body }));
  process.exit(0);
}

// ---- child mode: one slow export, for the parent to kill
if (childMode === '--child') {
  await handler(standingBetween(watch(() => {}, 120), () => {}), { fileId: childFileId, mimeType: 'text/csv', savePath: childSavePath });
  process.exit(0);
}

await rm(workdir, { recursive: true, force: true });
await mkdir(workdir, { recursive: true });
const stamp = new Date().toISOString();
say(`# export_file fault injection, ${stamp}`);
say(`code under test: ${execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD']).toString().trim()} (dist built from it; node ${process.version})`);
say('account: the dedicated agent test account (label "agents"); every fixture below is made and removed by this pass');

// ---- antecedents (adjacent API: the Drive client directly, with the suite's own auth module)
const hex = (n) => createHash('sha256').update(String(n)).digest('hex');
const lines = [];
for (let i = 0; i < 80_000; i++) {
  const h = hex(i) + hex(-i - 1);
  lines.push(`r${String(i).padStart(7, '0')},x${h.slice(0, 22)},y${h.slice(22, 44)},z${h.slice(44, 66)},w${h.slice(66, 88)}`);
}
const csv = `${lines.join('\n')}\n`;
const expected = Buffer.from(csv.replaceAll('\n', '\r\n').replace(/\r\n$/, ''));
say('', '## Antecedents');
const folder = await drive.files.create({ requestBody: { name: `issue-423-fault-${stamp}`, mimeType: 'application/vnd.google-apps.folder' }, fields: 'id' });
say(`folder ${folder.data.id}`);
const sheet = await drive.files.create({
  requestBody: { name: 'issue-423-fault-sheet', parents: [folder.data.id], mimeType: 'application/vnd.google-apps.spreadsheet' },
  media: { mimeType: 'text/csv', body: csv },
  fields: 'id,mimeType',
});
const fileId = sheet.data.id;
say(`sheet ${fileId} (${sheet.data.mimeType}), from 80000 rows, ${Buffer.byteLength(csv)} bytes of CSV`);
say(`its text/csv export is expected to be the same rows with CRLF line endings and no final line ending: ${expected.byteLength} bytes, md5 ${md5(expected)}`);

const parts = async (dir) => (await readdir(dir)).filter((name) => name.endsWith('.part'));
const PRIOR = 'the file that was at savePath before the export\n';

try {
  // ================= 1
  say('', '## 1. Nothing injected: watch the bytes arrive and the file appear');
  {
    const dir = path.join(workdir, 'one');
    await mkdir(dir);
    const savePath = path.join(dir, 'export.csv');
    const seen = { chunks: 0, largest: 0, partNames: new Set(), partSizes: [], finalSeenEarly: false };
    const result = await handler(
      standingBetween(
        watch(async (total, count, size) => {
          seen.chunks = count;
          seen.largest = Math.max(seen.largest, size);
          if (count % 40 === 0) {
            const names = await readdir(dir);
            for (const name of names.filter((n) => n.endsWith('.part'))) {
              seen.partNames.add(name);
              seen.partSizes.push(`${(await stat(path.join(dir, name))).size} on disk when ${total} had arrived`);
            }
            if (names.includes('export.csv')) seen.finalSeenEarly = true;
          }
        }),
      ),
      { fileId, mimeType: 'text/csv', savePath },
    );
    say(`  receipt: ${JSON.stringify(result)}`);
    say(`  the body arrived in ${seen.chunks} chunks, the largest ${seen.largest} bytes`);
    say(`  during the transfer the directory held: ${[...seen.partNames].join(', ')}`);
    say(`  samples: ${seen.partSizes.slice(0, 4).join('; ')}`);
    const saved = await readFile(savePath);
    check('the body arrived in many chunks, none close to the whole', seen.chunks > 20 && seen.largest < expected.byteLength / 10, `${seen.chunks} chunks, largest ${seen.largest}`);
    check('the bytes went to one file named .google-mcp-<uuid>.part beside the destination', seen.partNames.size === 1 && /^\.google-mcp-[0-9a-f-]{36}\.part$/.test([...seen.partNames][0]));
    check('savePath did not exist while the transfer ran', !seen.finalSeenEarly);
    check('afterwards the directory holds only export.csv', JSON.stringify(await readdir(dir)) === '["export.csv"]');
    check('receipt.size equals the file size on disk', result.size === saved.byteLength, `${result.size} vs ${saved.byteLength}`);
    check('the saved bytes are the expected export, byte for byte', saved.equals(expected), `md5 ${md5(saved)} vs ${md5(expected)}`);
  }

  // ================= 2
  say('', '## 2. [injected] the connection drops after 3 MiB; nothing was at savePath');
  {
    const dir = path.join(workdir, 'two', 'not-there-yet');
    const savePath = path.join(dir, 'export.csv');
    const seen = { bytes: 0 };
    let error;
    let result;
    try {
      result = await handler(standingBetween(cutAfter(3 * 1024 * 1024, seen)), { fileId, mimeType: 'text/csv', savePath });
    } catch (caught) {
      error = caught;
    }
    say(`  [injected] the stream failed with "socket hang up" once ${seen.bytes} bytes of Drive's body had gone by`);
    say(`  handler threw: ${error?.message}`);
    check('the call threw; no receipt was returned', error !== undefined && result === undefined);
    check('the error names the path and says it is as it was', error?.message === `Saving to ${savePath} failed, and that path is as it was: socket hang up`);
    check('nothing is at savePath', !(await exists(savePath)));
    check('no .part file remains', JSON.stringify(await readdir(dir)) === '[]', JSON.stringify(await readdir(dir)));
    say(`  observed: the parent directory the transfer created (${path.relative(workdir, dir)}) is still there, empty: ${await exists(dir)}`);
  }

  // ================= 3
  say('', '## 3. [injected] the connection drops after 3 MiB; a file was already at savePath');
  {
    const dir = path.join(workdir, 'three');
    await mkdir(dir);
    const savePath = path.join(dir, 'export.csv');
    await writeFile(savePath, PRIOR);
    const seen = { bytes: 0 };
    let error;
    try {
      await handler(standingBetween(cutAfter(3 * 1024 * 1024, seen)), { fileId, mimeType: 'text/csv', savePath });
    } catch (caught) {
      error = caught;
    }
    say(`  [injected] the stream failed once ${seen.bytes} bytes had gone by`);
    say(`  handler threw: ${error?.message}`);
    check('the call threw', error !== undefined);
    check('the file at savePath is byte for byte what it was', (await readFile(savePath, 'utf8')) === PRIOR);
    check('the directory holds only that file', JSON.stringify(await readdir(dir)) === '["export.csv"]', JSON.stringify(await readdir(dir)));
  }

  // ================= 4
  say('', '## 4. The local write fails: the destination directory is read-only (nothing injected into the stream)');
  {
    const dir = path.join(workdir, 'four');
    await mkdir(dir);
    const savePath = path.join(dir, 'export.csv');
    await writeFile(savePath, PRIOR);
    await chmod(dir, 0o555);
    let error;
    const started = Date.now();
    try {
      await handler(standingBetween((body) => body), { fileId, mimeType: 'text/csv', savePath });
    } catch (caught) {
      error = caught;
    }
    await chmod(dir, 0o755);
    say(`  handler threw after ${Date.now() - started} ms: ${error?.message}`);
    check('the call threw, naming the path', error?.message.startsWith(`Saving to ${savePath} failed, and that path is as it was: EACCES`));
    check('the file at savePath is byte for byte what it was', (await readFile(savePath, 'utf8')) === PRIOR);
    check('the directory holds only that file', JSON.stringify(await readdir(dir)) === '["export.csv"]');
  }

  // ================= 5
  say('', '## 5. [injected] the server process is killed (SIGKILL) partway through a slowed transfer');
  {
    const dir = path.join(workdir, 'five');
    await mkdir(dir);
    const savePath = path.join(dir, 'export.csv');
    await writeFile(savePath, PRIOR);
    const child = spawn(process.execPath, [process.argv[1], worktree, workdir, '--child', fileId, savePath], { stdio: 'inherit' });
    const ended = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
    let killedAt;
    for (let i = 0; i < 600 && killedAt === undefined; i++) {
      await sleep(50);
      const [name] = await parts(dir);
      if (name === undefined) continue;
      const size = (await stat(path.join(dir, name))).size;
      if (size >= 256 * 1024) {
        child.kill('SIGKILL');
        killedAt = size;
      }
    }
    if (killedAt === undefined) child.kill('SIGKILL'); // never leave the slow child running
    const end = await ended;
    say(`  [injected] SIGKILL when the .part file held ${killedAt} bytes; the process ended with ${JSON.stringify(end)}`);
    const names = await readdir(dir);
    const left = names.filter((n) => n.endsWith('.part'));
    say(`  the directory afterwards: ${JSON.stringify(names)}${left[0] ? `; the .part file holds ${(await stat(path.join(dir, left[0]))).size} of ${expected.byteLength} bytes` : ''}`);
    check('the process was killed mid-transfer', end.signal === 'SIGKILL' && killedAt !== undefined);
    check('the file at savePath is byte for byte what it was; the partial bytes are not under that name', (await readFile(savePath, 'utf8')) === PRIOR);
    check('the partial bytes stay behind in the .part file, as the README says they can', left.length === 1 && /^\.google-mcp-[0-9a-f-]{36}\.part$/.test(left[0]));
  }

  // ================= 6 and 7
  // Each runs in its own Node process: if an 'error' event went unheard, Node would end that
  // process, and the exit status below would say so, while this pass still cleans up.
  const early = async (variant, dir, savePath) => {
    const child = spawn(process.execPath, [process.argv[1], worktree, workdir, '--early', fileId, savePath, variant], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    const end = await new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
    const report = end.code === 0 ? JSON.parse(out.trim().split('\n').at(-1)) : undefined;
    say(`  the process ended with ${JSON.stringify(end)}`);
    if (report) say(`  the body: ${report.body}`, `  handler threw: ${report.threw}`, `  cause: ${report.cause}`);
    else say(`  stderr: ${err.split('\n').filter((line) => line.trim() !== '').slice(0, 5).join(' | ')}`);
    check("the process did not end on an unheard 'error' event; the call settled", end.code === 0 && report !== undefined);
    check('the call threw; no receipt was returned', report?.threw !== undefined && report?.receipt === undefined);
    check('the error names the path and says it is as it was', report?.threw === `Saving to ${savePath} failed, and that path is as it was: socket hang up`);
    return report;
  };
  say('', "## 6. [injected] Drive's own body fails on the tick after files.export answers, before it is piped; a file was already at savePath");
  {
    const dir = path.join(workdir, 'six');
    await mkdir(dir);
    const savePath = path.join(dir, 'export.csv');
    await writeFile(savePath, PRIOR);
    await early('own', dir, savePath);
    check('the file at savePath is byte for byte what it was', (await readFile(savePath, 'utf8')) === PRIOR);
    check('the directory holds only that file', JSON.stringify(await readdir(dir)) === '["export.csv"]', JSON.stringify(await readdir(dir)));
  }
  say('', "## 7. [injected] the same failure on a new stream nothing else listens to, fed by Drive's body; the parent directories did not exist");
  {
    const dir = path.join(workdir, 'seven', 'not-there-yet');
    const savePath = path.join(dir, 'export.csv');
    await early('fresh', dir, savePath);
    check('nothing is at savePath', !(await exists(savePath)));
    check('no .part file remains', (await exists(dir)) && JSON.stringify(await readdir(dir)) === '[]', JSON.stringify(await readdir(dir).catch(() => 'no directory')));
    say(`  observed: the parent directory the transfer created (${path.relative(workdir, dir)}) is still there, empty: ${await exists(dir)}`);
  }
} finally {
  say('', '## Cleanup');
  for (const id of [fileId, folder.data.id]) {
    const gone = await drive.files.delete({ fileId: id });
    const after = await drive.files.get({ fileId: id, fields: 'id' }).then((r) => r.status, (e) => e.status ?? e.response?.status);
    say(`  files.delete ${id} -> ${gone.status}; files.get afterwards -> ${after}`);
    check(`${id} is gone`, gone.status === 204 && after === 404);
  }
  await rm(workdir, { recursive: true, force: true });
  say(`  working directory removed: ${!(await exists(workdir))}`);
}

say('', '## Result');
say(failures.length === 0 ? 'every check passed' : `${failures.length} check(s) FAILED:\n- ${failures.join('\n- ')}`);
process.exit(failures.length === 0 ? 0 : 1);
