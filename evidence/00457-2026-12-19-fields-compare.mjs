// usage: node 00457-2026-12-19-fields-compare.mjs <ga-text-dir> <head-tools-list.json>
// For each of the eleven GA pages, reads the "JSON representation" block of every message type and
// compares its field names with the property names of the matching object in the head server's wire schema.
import { readFileSync } from 'node:fs';
const ELEVEN = ['get_message','get_draft','send_message','update_draft','update_label','create_filter','list_filters','trash_message','trash_thread','untrash_message','untrash_thread'];
const [dir, headFile] = process.argv.slice(2);
const head = JSON.parse(readFileSync(headFile, 'utf8'));

function pageTypes(text) {
  // => { section: 'Input Schema' | 'Output Schema', types: [{ name, fields: {name: typeText} }] }[]
  const lines = text.split('\n');
  const sections = { 'Input Schema': [], 'Output Schema': [] };
  let section = null;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === 'Input Schema' || lines[i] === 'Output Schema') { section = lines[i]; continue; }
    if (lines[i] === 'Tool Annotations') break;
    if (section && lines[i].startsWith('JSON representation')) {
      const name = lines[i - 1];
      let j = i + 1; let depth = 0; const fields = {}; let key = null;
      for (; j < lines.length; j++) {
        const l = lines[j];
        const m = depth === 1 && l.match(/^"([A-Za-z_]+)": ?(.*)$/);
        if (m) { key = m[1]; fields[key] = m[2].replace(/,$/, ''); }
        else if (depth >= 1 && key && l !== '}' && !l.startsWith('//') && l !== '|') fields[key] += ` ${l.replace(/,$/, '')}`;
        depth += (l.match(/[{[]/g) ?? []).length - (l.match(/[}\]]/g) ?? []).length;
        if (depth === 0 && j > i + 1) break;
      }
      sections[section].push({ name, fields });
      i = j;
    }
  }
  return sections;
}
function resolve(s, root) { return s?.$ref ? (root.$defs ?? {})[s.$ref.split('/').pop()] : s; }
function wireObject(root, path) {
  let s = root;
  for (const seg of path) { s = resolve(s.properties?.[seg], root); if (s?.type === 'array') s = resolve(s.items, root); if (!s) return null; }
  return s;
}
// Where each named page type sits in the wire schema of each tool (path from the schema root).
const WHERE = {
  Attachment: ['attachments'], AttachmentMetadata: ['attachments'], AddressDisplayName: ['addressDisplayNames'],
  FilterCriteria: ['criteria'], FilterAction: ['action'], LabelColor: ['color'], Filter: ['filters'],
};
const NESTED_IN_FILTER = { FilterCriteria: ['filters', 'criteria'], FilterAction: ['filters', 'action'] };
// A page field the wire input omits on purpose: the page itself marks it "Output only".
const OUTPUT_ONLY_ON_INPUT = { Attachment: ['id'] };
let ok = true;
for (const name of ELEVEN) {
  const tool = head.tools.find((t) => t.name === name);
  const sections = pageTypes(readFileSync(`${dir}/${name}.txt`, 'utf8'));
  for (const [section, types] of Object.entries(sections)) {
    const root = section === 'Input Schema' ? tool.inputSchema : tool.outputSchema;
    if (types.length === 0) {
      const wire = Object.keys(root.properties ?? {});
      const match = wire.length === 0;
      ok &&= match;
      console.log(`${match ? 'MATCH   ' : 'DIFF    '} ${name} ${section}: page documents no fields; wire has ${wire.length === 0 ? 'none' : wire.join(', ')}`);
      continue;
    }
    types.forEach((type, index) => {
      let path = index === 0 ? [] : (name === 'list_filters' && section === 'Output Schema' && NESTED_IN_FILTER[type.name]) || WHERE[type.name];
      const obj = path ? wireObject(root, path) : null;
      if (!obj) { ok = false; console.log(`UNMAPPED ${name} ${section} ${type.name}: page fields ${Object.keys(type.fields).join(', ')}`); return; }
      const page = Object.keys(type.fields), wire = Object.keys(obj.properties ?? {});
      const skipped = section === 'Input Schema' ? (OUTPUT_ONLY_ON_INPUT[type.name] ?? []) : [];
      const onlyPage = page.filter((f) => !wire.includes(f) && !skipped.includes(f)), onlyWire = wire.filter((f) => !page.includes(f));
      const match = onlyPage.length === 0 && onlyWire.length === 0;
      ok &&= match;
      console.log(`${match ? 'MATCH   ' : 'DIFF    '} ${name} ${section} ${type.name}${path.length ? ` (at ${path.join('.')})` : ''}: ${page.length} page fields, ${wire.length} wire fields${onlyPage.length ? `; only on page: ${onlyPage.join(', ')}` : ''}${onlyWire.length ? `; only on wire: ${onlyWire.join(', ')}` : ''}${skipped.length ? `; page field ${skipped.join(', ')} is marked "Output only" on the page and is not an input` : ''}`);
    });
  }
}
console.log(`\nevery mapped type has identical field names: ${ok}`);
