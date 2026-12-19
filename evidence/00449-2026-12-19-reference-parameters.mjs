// What each Google reference page documents as the method's parameters, beside what the
// client library's generated type (from the discovery document) lists for the same method.
// usage: node reference-parameters.mjs <repo-root>
import { readFileSync } from 'node:fs';
const root = process.argv[2];
const base = 'https://developers.google.com/workspace/calendar/api/v3/reference/';
const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const types = readFileSync(`${root}/node_modules/@googleapis/calendar/build/v3.d.ts`, 'utf8');
const version = JSON.parse(readFileSync(`${root}/node_modules/@googleapis/calendar/package.json`, 'utf8')).version;
const typeParams = (name) => {
  const m = types.match(new RegExp(`export interface ${name.replace(/\$/g, '\\$')} extends StandardParameters \\{([\\s\\S]*?)\\n    \\}`));
  return [...(m?.[1] ?? '').matchAll(/^\s{8}(\w+)\?:/gm)].map((x) => x[1]);
};
console.log(`# fetched ${new Date().toISOString()}; @googleapis/calendar ${version}`);
for (const [page, type] of [['acl/watch', 'Params$Resource$Acl$Watch'], ['acl/list', 'Params$Resource$Acl$List'], ['events/watch', 'Params$Resource$Events$Watch']]) {
  const res = await fetch(`${base}${page}?hl=en`, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; reference-check)', 'accept-language': 'en' } });
  const html = await res.text();
  const section = html.match(/id="parameters"[\s\S]*?(?=<h3[^>]*id="auth")/)?.[0] ?? '';
  const rows = [...section.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => strip(c[1])));
  console.log(`\n## ${base}${page}?hl=en  [HTTP ${res.status}]`);
  console.log('Parameters section of the page:');
  for (const cells of rows.slice(1)) console.log(cells.length === 1 ? `  [${cells[0]}]` : `    ${cells[0]} (${cells[1]}): ${cells[2].slice(0, 110)}`);
  const documented = rows.slice(1).filter((c) => c.length === 3).map((c) => c[0]);
  const listed = typeParams(type);
  console.log(`Documented on the page: ${documented.join(', ')}`);
  console.log(`Listed by ${type}: ${listed.join(', ')}`);
  console.log(`In the type but not on the page: ${listed.filter((p) => p !== 'requestBody' && !documented.includes(p)).join(', ') || '(none)'}`);
}
