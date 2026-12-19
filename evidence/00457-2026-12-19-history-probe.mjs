// usage: node 00457-2026-12-19-history-probe.mjs <head-checkout> <startHistoryId> <transcript.json>...
// Read-only. Lists every message added or deleted in the test mailbox since <startHistoryId> and marks
// whether its id appears in the given live-pass transcripts (a message those passes created) or not.
import { readFileSync } from 'node:fs';
import { connect } from './00457-2026-12-19-mcp-stdio.mjs';
const [dir, startHistoryId, ...transcripts] = process.argv.slice(2);
const mine = new Set(transcripts.flatMap((f) => readFileSync(f, 'utf8').match(/\b1[0-9a-f]{15}\b/g) ?? []));
const head = await connect(`${dir}/dist/gmail/index.js`, 'agents');
const made = (id) => new Date(Number(BigInt(`0x${id}`) >> 20n)).toISOString();
let pageToken; let pages = 0; const lines = [];
do {
  const r = await head.call('list_history', { startHistoryId, historyTypes: ['messageAdded', 'messageDeleted'], ...(pageToken ? { pageToken } : {}) });
  if (r.isError) throw new Error(r.content[0].text);
  for (const h of r.structuredContent.history ?? [])
    for (const kind of ['messagesAdded', 'messagesDeleted'])
      for (const e of h[kind] ?? []) lines.push({ history: h.id, kind, id: e.message.id, who: mine.has(e.message.id) ? 'in the transcripts' : 'not in the transcripts' });
  pageToken = r.structuredContent.nextPageToken; pages += 1;
} while (pageToken && pages < 40);
head.close();
const count = (kind, who) => lines.filter((l) => l.kind === kind && l.who === who).length;
console.log(`history since ${startHistoryId}, read ${new Date().toISOString()}`);
for (const kind of ['messagesAdded', 'messagesDeleted']) console.log(`${kind}: ${count(kind, 'in the transcripts')} in the transcripts, ${count(kind, 'not in the transcripts')} not in the transcripts`);
const foreignDeleted = lines.filter((l) => l.kind === 'messagesDeleted' && l.who === 'not in the transcripts').map((l) => made(l.id)).sort();
console.log(`deleted messages not in the transcripts were created between ${foreignDeleted[0]} and ${foreignDeleted.at(-1)} (creation time is the top bits of a Gmail message id)`);
const addedMine = lines.filter((l) => l.kind === 'messagesAdded' && l.who === 'in the transcripts').map((l) => l.id);
const deletedMine = new Set(lines.filter((l) => l.kind === 'messagesDeleted' && l.who === 'in the transcripts').map((l) => l.id));
console.log(`every transcript message that was added is also deleted: ${addedMine.every((id) => deletedMine.has(id))}`);
console.log();
for (const l of lines) console.log(`${l.history} ${l.kind.padEnd(15)} ${l.id} created ${made(l.id)} ${l.who}`);
