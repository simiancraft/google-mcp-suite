// Compares Google's published MCP tool pages for send_message and add_reaction with what the
// built Chat service definition emits in tools/list, and quotes the page sentences that the
// local send_message refusals transcribe.
// Usage: bun compare-published.mjs <repo-root>   (after `bun install --frozen-lockfile && bun run build`)
// Reads two public documentation pages over HTTPS; touches no Google account.
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(process.argv[2] ?? '.');
const { toolDefinitions } = await import(`${root}/dist/lib/server.js`);
const { service } = await import(`${root}/dist/chat/service.js`);
const emitted = Object.fromEntries(toolDefinitions(service.operations).map((tool) => [tool.name, tool]));

const prefix = 'https://developers.google.com/workspace/chat/api/reference/mcp/tools_list/';
const rows = [];
let failures = 0;
const check = (tool, what, published, ours) => {
  const same = JSON.stringify(published) === JSON.stringify(ours);
  if (!same) failures += 1;
  rows.push(`| \`${tool}\` | ${what} | \`${JSON.stringify(published)}\` | \`${JSON.stringify(ours)}\` | ${same ? 'match' : 'DIFFERS'} |`);
};

// A page is a list of `### TypeName` sections, each with a "| `field` | `type` Required. ... |" table.
function parse(page) {
  const name = page.match(/^## Tool: `([^`]+)`/m)?.[1];
  const hintLine = page.match(/^Destructive Hint:.*$/m)?.[0] ?? '';
  const hint = (label) => {
    const mark = hintLine.match(new RegExp(`${label} Hint: (\\S+)`))?.[1];
    return mark === '✅' ? true : mark === '❌' ? false : undefined;
  };
  const types = {};
  let current;
  let region;
  for (const line of page.split('\n')) {
    if (/^## Input Schema/.test(line)) region = 'input';
    if (/^## Output Schema/.test(line)) region = 'output';
    if (/^## Authorization Scopes/.test(line)) region = undefined;
    const heading = line.match(/^### (\w+)$/);
    if (heading) {
      current = { region, fields: [], required: [] };
      types[heading[1]] = current;
      continue;
    }
    const field = line.match(/^\| `(\w+)(\[\])?` \| (.*)\|$/);
    if (field && current) {
      current.fields.push(field[1]);
      if (/^`+[^`]*`+(?:[^`]*`+)* Required\./.test(field[3]) || /\) Required\.|` Required\./.test(field[3]))
        current.required.push(field[1]);
    }
  }
  return {
    name,
    hintLine,
    annotations: {
      readOnlyHint: hint('Read Only'),
      destructiveHint: hint('Destructive'),
      idempotentHint: hint('Idempotent'),
      openWorldHint: hint('Open World'),
    },
    types,
    hasOutputFields: Object.values(types).some((type) => type.region === 'output' && type.fields.length > 0),
  };
}

const shape = (schema) => ({
  fields: Object.keys(schema?.properties ?? {}),
  required: schema?.required ?? [],
});

const pages = [];
// Sentences on the send_message page that the local refusals transcribe; each must be found verbatim.
const sentences = [
  ['all-users prohibition', /Mentioning all users \(e\.g\., using `@all` or an HTML tag with `users\/all`\) is strictly prohibited\./],
  ['mention cap', /A maximum of 10 mentions are allowed per message\./],
  ['inline citation cap', /A maximum of 20 inline citations are allowed per message\./],
  ['cited source cap', /A maximum of 50 cited sources are allowed in total across all inline citations and footer sources in a message\./],
];
const quoted = [];
for (const tool of ['send_message', 'add_reaction']) {
  const url = `${prefix}${tool}`;
  const response = await fetch(url, { headers: { accept: 'text/markdown' } });
  const page = await response.text();
  pages.push({ url, status: response.status, bytes: Buffer.byteLength(page), sha256: createHash('sha256').update(page).digest('hex') });
  const published = parse(page);
  const ours = emitted[tool];
  check(tool, 'wire name', published.name, ours?.name);
  check(tool, 'hints (readOnly, destructive, idempotent, openWorld)', published.annotations, ours?.annotations);
  check(tool, 'source link equals the page', url, ours?._meta?.['com.simiancraft.google-mcp/source']);
  if (tool === 'send_message') {
    for (const [what, pattern] of sentences) {
      const found = page.match(pattern)?.[0];
      if (!found) failures += 1;
      quoted.push(`| ${what} | ${found ? `"${found}"` : 'NOT FOUND'} |`);
    }
    const input = shape(ours.inputSchema);
    check(tool, 'input fields', published.types.SendMessageRequest.fields, input.fields);
    check(tool, 'required inputs', published.types.SendMessageRequest.required, input.required);
    const citation = shape(ours.inputSchema.properties.inlineCitations.items);
    check(tool, 'Citation fields', published.types.Citation.fields, citation.fields);
    check(tool, 'Citation required', published.types.Citation.required, citation.required);
    for (const [where, schema] of [
      ['footerCitedSources', ours.inputSchema.properties.footerCitedSources.items],
      ['Citation.citedSources', ours.inputSchema.properties.inlineCitations.items.properties.citedSources.items],
    ]) {
      const source = shape(schema);
      check(tool, `CitedSource fields (${where})`, published.types.CitedSource.fields, source.fields);
      check(tool, `CitedSource required (${where})`, published.types.CitedSource.required, source.required);
    }
    check(tool, 'cards is an array of open objects', 'array of object', `${ours.inputSchema.properties.cards.type} of ${ours.inputSchema.properties.cards.items.type}`);
    check(tool, 'output fields', published.types.SendMessageResponse.fields, shape(ours.outputSchema).fields);
    const message = ours.outputSchema.properties.message;
    check(tool, 'ChatMessage fields', published.types.ChatMessage.fields, shape(message).fields);
    check(tool, 'User fields', published.types.User.fields, shape(message.properties.sender).fields);
    check(tool, 'ChatAttachmentMetadata fields', published.types.ChatAttachmentMetadata.fields, shape(message.properties.attachments.items).fields);
    check(tool, 'ReactionSummary fields', published.types.ReactionSummary.fields, shape(message.properties.reactionSummaries.items).fields);
    check(tool, 'QuotedMessageMetadata fields', published.types.QuotedMessageMetadata.fields, shape(message.properties.quotedMessageMetadata).fields);
    check(tool, 'ForwardedMetadata fields', published.types.ForwardedMetadata.fields, shape(message.properties.quotedMessageMetadata.properties.forwardedMetadata).fields);
  } else {
    const input = shape(ours.inputSchema);
    check(tool, 'input fields', published.types.AddReactionRequest.fields, input.fields);
    check(tool, 'required inputs', published.types.AddReactionRequest.required, input.required);
    check(tool, 'output has fields', published.hasOutputFields, shape(ours.outputSchema).fields.length > 0);
  }
  rows.push(`| \`${tool}\` | published hint line, verbatim | ${published.hintLine.replaceAll('\\|', '/')} | | |`);
}

console.log('# Published MCP tool pages against the emitted tools/list definitions');
console.log();
console.log(`fetched (UTC): ${new Date().toISOString()}`);
for (const page of pages) console.log(`- ${page.url}: HTTP ${page.status}, ${page.bytes} bytes, sha256 ${page.sha256}`);
console.log();
console.log('| Tool | Compared | Published | Emitted | Result |');
console.log('|---|---|---|---|---|');
for (const row of rows) console.log(row);
console.log();
console.log('Sentences on the send_message page that the local refusals transcribe, verbatim as fetched:');
console.log();
console.log('| Rule | Sentence found on the page |');
console.log('|---|---|');
for (const row of quoted) console.log(row);
console.log();
console.log(`comparisons: ${rows.filter((row) => / (match|DIFFERS) \|$/.test(row)).length}; sentences looked for: ${sentences.length}`);
console.log(`differences or missing sentences: ${failures}`);
process.exit(failures ? 1 : 0);
