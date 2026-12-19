// One-change mutants of the download_media_item handler, each run against the
// operation's own test file. A mutant is KILLED when the test run exits
// non-zero, and SURVIVED when every test still passes.
//
// Run it in a scratch checkout: it rewrites handler.ts for each mutant and
// restores the original text afterwards.
//
// This is the list for the handler as of 96c1d7f: M29 is re-keyed to the
// `accepted` predicate that commit introduced, and M40 to M46 mutate the
// adapter that closes a rejected (401) body. M01 to M39 are otherwise the
// list run at f3fc723.
//
// usage: node mutation-check.mjs <scratch checkout> <bun binary>
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [root, bun] = process.argv.slice(2);
const HANDLER = 'src/photos/methods/download_media_item/handler.ts';
const TEST = 'src/photos/methods/download_media_item/handler.test.ts';
const file = join(root, HANDLER);
const original = readFileSync(file, 'utf8');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();

// [id, what the mutant does, [find, replace] pairs; each find occurs exactly once]
const mutants = [
  ['M01', 'any host accepted', [['    !MEDIA_HOSTS.has(url.hostname)\n', '    false\n']]],
  ['M02', 'plain http accepted', [["url.protocol !== 'https:' ||", 'false ||']]],
  ['M03', 'any port accepted', [["url.port !== '' ||", 'false ||']]],
  ['M04', 'userinfo accepted (username and password checks both removed)', [["url.username !== '' ||\n    url.password !== '' ||", 'false ||']]],
  ['M05', 'username check alone removed', [["url.username !== '' ||", 'false ||']]],
  ['M06', 'password check alone removed', [["url.password !== '' ||", 'false ||']]],
  ['M07', 'redirects followed automatically', [["redirect: 'manual',", "redirect: 'follow',"]]],
  ['M08', 'redirect target not checked', [['url = mediaDestination(location, url);', 'url = new URL(location, url);']]],
  ['M09', 'relative redirect target resolved without the current URL', [['url = mediaDestination(location, url);', 'url = mediaDestination(location);']]],
  ['M10', 'redirect limit raised to 50', [['const MAX_REDIRECTS = 5;', 'const MAX_REDIRECTS = 50;']]],
  ['M11', 'redirect limit off by one (four redirects allowed)', [['hop <= MAX_REDIRECTS', 'hop < MAX_REDIRECTS']]],
  ['M12', 'a redirect without a Location is not refused', [["    if (location === null) throw new Error('Media request was redirected without a target.');\n", '']]],
  ['M13', 'any status carrying a Location is followed, not only 301/302/303/307/308', [['if (!REDIRECT_STATUSES.has(res.status)) {', "if (res.headers.get('location') === null) {"]]],
  ['M14', 'declared Content-Length not checked', [["assertWithinCap(res.headers.get('content-length'), CAP);", 'assertWithinCap(null, CAP);']]],
  ['M15', 'running byte count not checked', [['        assertWithinCap(size, CAP);\n', '']]],
  ['M16', 'cap doubled', [['limit: MAX_DOWNLOAD_BYTES,', 'limit: MAX_DOWNLOAD_BYTES * 2,']]],
  ['M17', 'query/fragment check reverted to search and hash (the pre-c8eb559 check)', [['base.href !== `${base.origin}${base.pathname}`', "base.search !== '' || base.hash !== ''"]]],
  ['M18', 'photo parameter =d changed', [["return '=d';", "return '=dl';"]]],
  ['M19', 'video parameter =dv changed', [["return '=dv';", "return '=d';"]]],
  ['M20', 'scaled parameter order swapped', [['`=w${width}-h${height}`', '`=h${height}-w${width}`']]],
  ['M21', 'READY not required for video', [["if (status !== 'READY') {", 'if (false) {']]],
  ['M22', 'missing type defaults to a photo', [
    ['if (mediaItem.type === undefined) {', 'if (false) {'],
    ["if (mediaItem.type === 'PHOTO') return '=d';", "if (mediaItem.type !== 'VIDEO') return '=d';"],
  ]],
  ['M23', 'savePath not checked by permittedFilePath', [['await permittedFilePath(args.savePath)', 'args.savePath']]],
  ['M24', 'path check moved after the network call', [[
    '  const target = args.savePath === undefined ? undefined : await permittedFilePath(args.savePath);\n  const bytes = await fetchMedia(client, new URL(`${base.href}${parameter}`));\n',
    '  const bytes = await fetchMedia(client, new URL(`${base.href}${parameter}`));\n  const target = args.savePath === undefined ? undefined : await permittedFilePath(args.savePath);\n',
  ]]],
  ['M25', 'O_NOFOLLOW dropped', [[' | constants.O_NOFOLLOW', '']]],
  ['M26', 'parent directories not created', [['    await mkdir(dirname(target), { recursive: true });\n', '']]],
  ['M27', 'disk response also carries data', [['path: target };', "path: target, data: bytes.toString('base64url') };"]]],
  ['M28', 'inline bytes encoded as base64, not base64url', [["size: bytes.byteLength, data: bytes.toString('base64url') }", "size: bytes.byteLength, data: bytes.toString('base64') }"]]],
  ['M29', '401 treated like any other status (no refresh)', [['const accepted = (status: number): boolean => status !== 401;', 'const accepted = (_status: number): boolean => true;']]],
  ['M30', 'expired-URL error text carries the request URL', [['`Google answered the media request with HTTP ${res.status}.', '`Google answered the media request for ${url.href} with HTTP ${res.status}.']]],
  ['M31', 'refusal text carries the full URL', [['Media URL is refused (host "${url.hostname}")', 'Media URL is refused (host "${url.href}")']]],
  ['M32', 'a Node stream body is not destroyed', [["if ('destroy' in body) body.destroy();", "if ('destroy' in body) return;"]]],
  ['M33', 'a web stream body is not cancelled', [['else await body.cancel();', 'else return;']]],
  ['M34', 'body not discarded on a declared oversize', [['        await discard(res.data);\n        throw error;', '        throw error;']]],
  ['M35', 'body not discarded on a non-200 status', [['    await discard(res.data);\n    if (!REDIRECT_STATUSES', '    if (!REDIRECT_STATUSES']]],
  ['M36', 'transport failure text not scrubbed', [['throw withoutRequestPath(error, url);', 'throw error;']]],
  ['M37', 'transport failure scrub leaves the query', [['const path = `${url.pathname}${url.search}`;', 'const path = url.pathname;']]],
  ['M38', 'transport failure scrub keyed on the first URL, not the hop that failed', [['throw withoutRequestPath(error, url);', 'throw withoutRequestPath(error, start);']]],
  ['M39', 'a 200 with no body is not treated as empty', [['res.data ?? []', 'res.data as never']]],
  ['M40', 'the adapter is not installed (gaxios reads the whole 401 body into the message)', [['        adapter: closeRejectedBody,\n', '']]],
  ['M41', 'the rejected body is not closed', [['  await discard(res.body);\n  return Object.assign', '  return Object.assign']]],
  ['M42', 'the stand-in is not substituted (gaxios is left the closed body to read)', [['  return Object.assign(res, { data: Readable.from([UNAUTHORIZED]) });', '  return res;']]],
  ['M43', 'the adapter closes every body, accepted or not', [['  if (accepted(res.status)) return res;\n', '']]],
  ['M44', 'the adapter leaves a 401 alone and closes a 403 instead', [['  if (accepted(res.status)) return res;', '  if (res.status !== 403) return res;']]],
  ['M45', 'the stand-in message carries the request URL', [['Readable.from([UNAUTHORIZED])', 'Readable.from([`${UNAUTHORIZED} ${String(options.url)}`])']]],
  ['M46', 'validateStatus rejects nothing while the adapter still closes a 401 (no refresh, body gone)', [['        validateStatus: accepted,', '        validateStatus: () => true,']]],
];

const lines = [];
const say = (line = '') => {
  lines.push(line);
  console.log(line);
};
say(`head: ${git('rev-parse', 'HEAD')}`);
say(`bun: ${execFileSync(bun, ['--version'], { encoding: 'utf8' }).trim()}`);
say(`mutated file: ${HANDLER}`);
say(`suite: bun test ${TEST}   (60 s limit per run)`);
say();

function run() {
  // A failing assertion can print a 40 MiB message; keep all of it so the exit code is the suite's own.
  const out = spawnSync(bun, ['test', TEST], { cwd: root, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 ** 3 });
  if (out.error && out.error.code !== 'ETIMEDOUT') throw out.error;
  const text = `${out.stdout}\n${out.stderr}`;
  const count = (word) => Number(text.match(new RegExp(`^\\s*(\\d+) ${word}$`, 'm'))?.[1] ?? Number.NaN);
  const failing = [...text.matchAll(/^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/gm)].map((m) => m[1]);
  return { status: out.status, timedOut: out.error?.code === 'ETIMEDOUT', pass: count('pass'), fail: count('fail'), failing };
}

let killed = 0;
const survived = [];
try {
  const clean = run();
  say(`unmutated: exit ${clean.status}; ${clean.pass} pass, ${clean.fail} fail`);
  if (clean.status !== 0) throw new Error('the unmutated suite does not pass; nothing to measure');
  say();
  for (const [id, what, edits] of mutants) {
    let text = original;
    for (const [find, replace] of edits) {
      if (text.split(find).length !== 2) throw new Error(`${id}: expected exactly one occurrence of ${JSON.stringify(find)}`);
      text = text.replace(find, () => replace);
    }
    writeFileSync(file, text);
    const result = run();
    if (result.timedOut) {
      killed += 1;
      say(`KILLED    ${id} ${what}  (the suite did not finish in 60 s)`);
    } else if (result.status === 0) {
      survived.push(id);
      say(`SURVIVED  ${id} ${what}  (exit 0; ${result.pass} pass, ${result.fail} fail)`);
    } else {
      killed += 1;
      say(`KILLED    ${id} ${what}  (exit ${result.status}; ${result.pass} pass, ${result.fail} fail)`);
      for (const name of result.failing) say(`            failing: ${name}`);
    }
  }
} finally {
  writeFileSync(file, original);
}
say();
say(`${killed} killed, ${survived.length} survived${survived.length ? ` (${survived.join(', ')})` : ''}, of ${mutants.length} mutants`);
say(`restored: git status --porcelain reports ${git('status', '--porcelain').split('\n').filter(Boolean).length} changed paths`);
