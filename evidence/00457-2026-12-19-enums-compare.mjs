// usage: node 00457-2026-12-19-enums-compare.mjs <ga-text-dir> <head-tools-list.json>
// Compares every enum type each GA page defines with the enum the head server lists for the matching wire field.
import { readFileSync } from 'node:fs';
const ELEVEN = ['get_message','get_draft','send_message','update_draft','update_label','create_filter','list_filters','trash_message','trash_thread','untrash_message','untrash_thread'];
const FIELD = { MessageFormat: 'messageFormat', LabelColorPreset: 'colorPreset', MessageListVisibility: 'messageListVisibility', LabelListVisibility: 'labelListVisibility', LabelType: 'labelType', SizeComparison: 'sizeComparison' };
const [dir, headFile] = process.argv.slice(2);
const head = JSON.parse(readFileSync(headFile, 'utf8'));
function find(schema, field, root = schema) {
  if (!schema || typeof schema !== 'object') return undefined;
  if (schema.$ref) return find((root.$defs ?? {})[schema.$ref.split('/').pop()], field, root);
  if (schema.properties?.[field]) return schema.properties[field];
  for (const v of [...Object.values(schema.properties ?? {}), schema.items]) { const hit = find(v, field, root); if (hit) return hit; }
  return undefined;
}
for (const name of ELEVEN) {
  const tool = head.tools.find((t) => t.name === name);
  const lines = readFileSync(`${dir}/${name}.txt`, 'utf8').split('\n');
  let section = null;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === 'Input Schema' || lines[i] === 'Output Schema') section = lines[i];
    if (lines[i] === 'Tool Annotations') break;
    if (section && lines[i] === 'Enums |') {
      const type = lines[i - 2];
      const values = [];
      for (let j = i + 1; /^[A-Z][A-Z0-9_]* \|$/.test(lines[j]); j += 2) values.push(lines[j].replace(' |', ''));
      const wire = find(section === 'Input Schema' ? tool.inputSchema : tool.outputSchema, FIELD[type])?.enum;
      if (!wire) { console.log(`UNMAPPED ${name} ${section} ${type}`); continue; }
      const onlyPage = values.filter((v) => !wire.includes(v)), onlyWire = wire.filter((v) => !values.includes(v));
      console.log(`${onlyPage.length || onlyWire.length ? 'DIFF ' : 'MATCH'} ${name} ${section} ${type} -> ${FIELD[type]}: ${values.length} page values, ${wire.length} wire values${onlyPage.length ? `; only on page: ${onlyPage.join(', ')}` : ''}${onlyWire.length ? `; only on wire: ${onlyWire.join(', ')}` : ''}`);
    }
  }
}
