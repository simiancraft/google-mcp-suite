// Live pairwise pass for get_start_page_token and list_changes over the built stdio Drive server.
// Everything it destroys it created: two disposable text files in the test account's My Drive.
// Both are permanently deleted and read back as not found. Nothing else is written.
//
// usage: node live.mjs <repo-root>
// env:   GOOGLE_MCP_ACCOUNT (the test account label)
//        POLL_MS (optional; pause between feed polls; default 3000)
//        POLL_TRIES (optional; polls before giving up on an expected change; default 20)
import { randomBytes } from 'node:crypto';

const [root] = process.argv.slice(2);
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);

const POLL_MS = Number(process.env.POLL_MS ?? 3000);
const POLL_TRIES = Number(process.env.POLL_TRIES ?? 20);
const run = randomBytes(4).toString('hex');

// Redaction: email addresses, and the account's My Drive root folder ID (a file's parentId).
const redact = (v) =>
  JSON.parse(
    JSON.stringify(v, (k, val) => (k === 'parentId' && typeof val === 'string' ? '[parent folder id redacted]' : val)).replace(
      /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g,
      '[email redacted]',
    ),
  );
const out = (label, value) => console.log(JSON.stringify(redact([new Date().toISOString(), label, value])));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, pass, detail) => {
  out(pass ? 'check ok' : 'CHECK FAILED', detail === undefined ? name : { name, detail });
  if (!pass) failures.push(name);
};

const transport = new StdioClientTransport({
  command: 'node',
  args: [`${root}/dist/drive/index.js`],
  env: { ...process.env },
});
const client = new Client({ name: 'proof-420-live', version: '0' });
await client.connect(transport);

const mine = new Set(); // file IDs this pass created
// A feed page as printed: this pass's entries in full, every other entry counted and not shown.
const pageView = (data) => {
  const changes = data?.changes ?? [];
  const own = changes.filter((c) => mine.has(c.fileId));
  return {
    changes: own,
    otherEntriesNotShown: changes.length - own.length,
    nextPageToken: data?.nextPageToken,
    newStartPageToken: data?.newStartPageToken,
    keys: data ? Object.keys(data).sort() : undefined,
  };
};
const call = async (name, args, { view, quiet = false } = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const ok = r.isError !== true;
  if (!quiet) {
    const result = ok ? (view ? view(r.structuredContent) : r.structuredContent) : { isError: true, text: r.content?.[0]?.text };
    out(`call ${name}`, { input: args, result });
  }
  return { ok, data: r.structuredContent, text: r.content?.[0]?.text };
};
const listChanges = (args, opts) => call('list_changes', args, { view: pageView, ...opts });

// Read from a caller-held token to the end of the list: follow nextPageToken until
// newStartPageToken appears. Returns every change, the per-page token shape, and the checkpoint.
const drain = async (pageToken, extra = {}, opts = {}) => {
  const changes = [];
  const pages = [];
  let token = pageToken;
  for (let i = 0; i < 200; i++) {
    const r = await listChanges({ pageToken: token, ...extra }, opts);
    if (!r.ok) return { ok: false, text: r.text, changes, pages };
    changes.push(...r.data.changes);
    pages.push({
      sent: token,
      entries: r.data.changes.length,
      nextPageToken: r.data.nextPageToken !== undefined,
      newStartPageToken: r.data.newStartPageToken !== undefined,
    });
    if (r.data.newStartPageToken !== undefined) return { ok: true, changes, pages, checkpoint: r.data.newStartPageToken };
    if (r.data.nextPageToken === undefined) return { ok: false, text: 'page carried neither token', changes, pages };
    token = r.data.nextPageToken;
  }
  return { ok: false, text: 'more than 200 pages', changes, pages };
};
// Poll the feed from one saved token until `done(changes)` holds; the token is re-sent each time.
const drainUntil = async (label, pageToken, extra, done) => {
  for (let attempt = 1; attempt <= POLL_TRIES; attempt++) {
    const d = await drain(pageToken, extra, { quiet: true });
    if (!d.ok) {
      out(`${label}: read failed`, d.text);
      return d;
    }
    if (done(d.changes)) {
      out(`${label}: seen on poll ${attempt}`, {
        pages: d.pages,
        ownEntries: d.changes.filter((c) => mine.has(c.fileId)),
        otherEntriesNotShown: d.changes.filter((c) => !mine.has(c.fileId)).length,
        checkpoint: d.checkpoint,
      });
      return d;
    }
    await sleep(POLL_MS);
  }
  out(`${label}: not seen after ${POLL_TRIES} polls`, {});
  return { ok: false, changes: [], pages: [] };
};
const entryFor = (changes, id) => changes.filter((c) => c.fileId === id);

let A;
let B;
const deleted = new Set();

try {
  // 0. The served definitions: annotations, provenance metadata, and input shape.
  const listed = (await client.listTools()).tools;
  for (const name of ['get_start_page_token', 'list_changes']) {
    const t = listed.find((x) => x.name === name);
    out(`tools/list ${name}`, {
      description: t?.description,
      annotations: t?.annotations,
      _meta: t?._meta,
      required: t?.inputSchema?.required ?? [],
      properties: Object.keys(t?.inputSchema?.properties ?? {}),
      additionalProperties: t?.inputSchema?.additionalProperties,
      outputProperties: Object.keys(t?.outputSchema?.properties ?? {}),
      outputRequired: t?.outputSchema?.required ?? [],
    });
    check(`${name} is served`, t !== undefined);
  }
  out('tools/list count', listed.length);
  for (const name of ['watch_changes', 'watch_file', 'stop_channel']) {
    check(`${name} is not served (watches stay deferred)`, !listed.some((x) => x.name === name));
  }

  // 1. Refusals that never reach Google: input validation.
  for (const [name, args] of [
    ['list_changes', {}],
    ['list_changes', { pageToken: '1', spaces: 'drive' }],
    ['list_changes', { pageToken: '1', pageSize: 1.5 }],
    ['get_start_page_token', { pageToken: '1' }],
  ]) {
    const r = await call(name, args);
    check(`${name} ${JSON.stringify(args)} is refused as invalid arguments`, !r.ok && /Invalid arguments/.test(r.text ?? ''));
  }

  // 2. A start token, with no receiver and nothing stored.
  const start = await call('get_start_page_token', {});
  if (!start.ok) throw new Error('get_start_page_token failed');
  const T0 = start.data.startPageToken;
  check('get_start_page_token returns a non-empty startPageToken and nothing else', typeof T0 === 'string' && T0.length > 0 && Object.keys(start.data).length === 1, {
    keys: Object.keys(start.data),
  });

  // 3. A quiet feed from that token: no changes, and a checkpoint.
  const quiet = await listChanges({ pageToken: T0 });
  check('quiet feed: list_changes(T0) is the end of the list', quiet.ok && quiet.data.newStartPageToken !== undefined && quiet.data.nextPageToken === undefined, {
    entries: quiet.data?.changes?.length,
  });

  // 4. Antecedents: two disposable files.
  const mk = async (suffix) => {
    const r = await call('create_file', {
      title: `proof-420 changes feed ${run} ${suffix}`,
      contentMimeType: 'text/plain',
      textContent: `disposable file for the #420 live pass (${run} ${suffix})`,
      disableConversionToGoogleType: true,
    });
    if (!r.ok) throw new Error(`create_file ${suffix} failed`);
    mine.add(r.data.id);
    return r.data;
  };
  A = await mk('A');
  B = await mk('B');

  // 5. Read back from the saved token, one entry per page, so continuation happens live.
  const both = (cs) => entryFor(cs, A.id).length > 0 && entryFor(cs, B.id).length > 0;
  const paged = await drainUntil('created files, pageSize 1 from T0', T0, { pageSize: 1 }, both);
  check('both created files appear in the feed read from the saved start token', paged.ok && both(paged.changes));
  const continuation = paged.pages.filter((p) => p.nextPageToken && !p.newStartPageToken);
  const terminal = paged.pages.filter((p) => p.newStartPageToken);
  check('a continuation page carried nextPageToken and no newStartPageToken', continuation.length >= 1, { continuationPages: continuation.length });
  check('exactly one page, the last, carried newStartPageToken, and it carried no nextPageToken', terminal.length === 1 && terminal[0] === paged.pages.at(-1) && !terminal[0].nextPageToken);
  check('no page with pageSize 1 held more than one entry', paged.pages.every((p) => p.entries <= 1), { entriesPerPage: paged.pages.map((p) => p.entries) });
  for (const f of [A, B]) {
    const [c, ...rest] = entryFor(paged.changes, f.id);
    check(`created file ${f.id}: one entry, removed false, changeType file, file state present with the title sent`, c !== undefined && rest.length === 0 && c.removed === false && c.changeType === 'file' && c.file?.id === f.id && c.file?.title === f.title && !Number.isNaN(Date.parse(c.time)), c);
  }
  const times = paged.changes.map((c) => Date.parse(c.time));
  check('entries arrive oldest first (time never decreases)', times.every((t, i) => i === 0 || t >= times[i - 1]), { times: paged.changes.map((c) => c.time) });
  const T1 = paged.checkpoint;

  // The same token with the default page size, and with each optional flag.
  const single = await listChanges({ pageToken: T0 });
  check('default page size: one terminal page holds both files', single.ok && both(single.data.changes) && single.data.newStartPageToken !== undefined);
  const myDrive = await listChanges({ pageToken: T0, restrictToMyDrive: true });
  check('restrictToMyDrive true is accepted alongside the always-sent includeItemsFromAllDrives, and still returns both My Drive files', myDrive.ok && both(myDrive.data.changes));
  const corpus = await listChanges({ pageToken: T0, includeCorpusRemovals: true });
  check('includeCorpusRemovals true is accepted', corpus.ok && both(corpus.data.changes));

  // 6. Trash one file: recorded as observed, with no expectation beyond "an entry appears".
  const trashed = await call('trash_file', { fileId: A.id });
  if (!trashed.ok) throw new Error('trash_file failed');
  const afterTrash = await drainUntil('trashed file A, from checkpoint T1', T1, {}, (cs) => entryFor(cs, A.id).some((c) => c.file?.trashed === true || c.removed === true));
  check('trashing produces an entry when read from the saved checkpoint', afterTrash.ok);
  const trashEntry = entryFor(afterTrash.changes, A.id).at(-1);
  out('observed: how a trashed file appears', { removed: trashEntry?.removed, fileTrashed: trashEntry?.file?.trashed, hasFile: trashEntry?.file !== undefined });
  check('file B, untouched since T1, has no entry in the read from T1', entryFor(afterTrash.changes, B.id).length === 0);
  const T2 = afterTrash.checkpoint;

  // 7. Permanently delete both; read removals from the saved checkpoint.
  for (const f of [A, B]) {
    const r = await call('delete_file', { fileId: f.id });
    if (r.ok) deleted.add(f.id);
    check(`delete_file ${f.id} succeeded`, r.ok);
  }
  const bothRemoved = (cs) => [A, B].every((f) => entryFor(cs, f.id).some((c) => c.removed === true));
  const afterDelete = await drainUntil('deleted files, from checkpoint T2', T2, {}, bothRemoved);
  check('both permanent deletions appear as removals when read from the saved checkpoint', afterDelete.ok && bothRemoved(afterDelete.changes));
  for (const f of [A, B]) {
    const c = entryFor(afterDelete.changes, f.id).at(-1);
    check(`removal of ${f.id}: removed true, fileId set, no file and no drive state`, c?.removed === true && c.fileId === f.id && !('file' in c) && !('drive' in c), c);
  }
  const T3 = afterDelete.checkpoint;
  const noRemovals = await drain(T2, { includeRemoved: false });
  check('includeRemoved false: the two removals are left out of the same read', noRemovals.ok && !noRemovals.changes.some((c) => mine.has(c.fileId) && c.removed === true), {
    ownEntries: noRemovals.changes.filter((c) => mine.has(c.fileId)),
  });

  // 8. Resume from the final token: nothing of this pass left to report, and a checkpoint.
  const resume = await listChanges({ pageToken: T3 });
  check('resume from the final checkpoint: no entries for this pass, end of list, a checkpoint returned', resume.ok && !resume.data.changes.some((c) => mine.has(c.fileId)) && resume.data.newStartPageToken !== undefined && resume.data.nextPageToken === undefined, {
    entries: resume.data?.changes?.length,
    sameCheckpoint: resume.data?.newStartPageToken === T3,
  });

  // 9. An old saved token stays readable: the first token again, now that both files are gone.
  const replay = await drain(T0, {}, { quiet: true });
  out('observed: the first token read again after the deletions', {
    ok: replay.ok,
    ownEntries: replay.changes.filter((c) => mine.has(c.fileId)),
    otherEntriesNotShown: replay.changes.filter((c) => !mine.has(c.fileId)).length,
    checkpoint: replay.checkpoint,
  });
  check('the first start token is still accepted after later checkpoints were issued', replay.ok);
  out('checkpoints, in the order the caller held them', { T0, T1, T2, T3 });

  // 10. driveId reaches Google (the test account's shared drives are only listed, never changed).
  const drives = await call('list_shared_drives', {}, { quiet: true });
  out('list_shared_drives', { ok: drives.ok, count: drives.data?.drives?.length ?? drives.data?.sharedDrives?.length, keys: drives.data ? Object.keys(drives.data) : undefined });
  const bogus = '0AProof420NoSuchDrive';
  const startDrive = await call('get_start_page_token', { driveId: bogus });
  check('get_start_page_token with an unknown driveId is refused by Google, naming that drive', !startDrive.ok && (startDrive.text ?? '').includes(bogus));
  const listDrive = await call('list_changes', { pageToken: T3, driveId: bogus });
  check('list_changes with an unknown driveId is refused by Google, naming that drive', !listDrive.ok && (listDrive.text ?? '').includes(bogus));

  // 11. Google's own refusals pass through as tool errors.
  const badToken = await call('list_changes', { pageToken: 'not-a-page-token' });
  check('a malformed pageToken is refused by Google as a tool error', !badToken.ok);
  const zero = await listChanges({ pageToken: T3, pageSize: 0 });
  out('observed: pageSize 0 (below the reference minimum of 1; the input schema does not bound it)', { ok: zero.ok, text: zero.ok ? undefined : zero.text });
} catch (err) {
  out('ABORTED', String(err?.message ?? err));
  failures.push('aborted');
} finally {
  // Cleanup: only what this pass created, then read back.
  for (const f of [A, B].filter(Boolean)) {
    if (!deleted.has(f.id)) {
      const r = await call('delete_file', { fileId: f.id });
      if (r.ok) deleted.add(f.id);
    }
    const g = await call('get_file_metadata', { fileId: f.id });
    check(`cleanup: ${f.id} reads back as not found`, !g.ok && /not found/i.test(g.text ?? ''));
  }
  out('created and destroyed', { created: [A?.id, B?.id].filter(Boolean), permanentlyDeleted: [...deleted] });
  out('verdict', failures.length === 0 ? 'PASS' : `FAIL: ${failures.join('; ')}`);
  await client.close();
}
process.exit(failures.length === 0 ? 0 : 1);
