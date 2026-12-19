// Acceptance item 1 of #413: where Google defines the three dropdown chip fields, and whether the
// set_data_validation input the head serves carries them under the same names, types, and nesting.
// Reads only: the public Sheets discovery document, two public reference pages, and tools/list of
// the built head (which sends nothing to Google).
// usage: node reference-check.mjs <head-checkout>
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const [, , headDir] = process.argv;
let ok = 0;
let failed = 0;
const check = (name, cond, detail) => {
  cond ? ok++ : failed++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
};
const names = (schema) => Object.keys(schema.properties).sort();

console.log(`date: ${new Date().toISOString()}`);

// 1. The discovery document.
const DISCOVERY = 'https://sheets.googleapis.com/$discovery/rest?version=v4';
const body = await (await fetch(DISCOVERY)).text();
const d = JSON.parse(body);
console.log(`\n===== ${DISCOVERY} =====`);
// Key order varies between responses, so the body has no stable hash; the revision is the referent.
console.log(`id ${d.id}, revision ${d.revision}, ${body.length} bytes`);
const S = d.schemas;
for (const n of ['DataValidationRule', 'BooleanCondition', 'ConditionValue', 'DropdownStyle', 'ColorStyle']) {
  console.log(`${n} properties: ${names(S[n]).join(', ')}`);
}
console.log('DataValidationRule.customUiMode:', JSON.stringify(S.DataValidationRule.properties.customUiMode));
console.log('BooleanCondition.allowMultipleSelections:', JSON.stringify(S.BooleanCondition.properties.allowMultipleSelections));
console.log('ConditionValue.dropdownStyle:', JSON.stringify(S.ConditionValue.properties.dropdownStyle));
console.log('DropdownStyle:', JSON.stringify(S.DropdownStyle));
console.log('SetDataValidationRequest.rule:', JSON.stringify(S.SetDataValidationRequest.properties.rule));

// 2. The human-readable reference pages the issue links.
console.log('\n===== reference pages: occurrences of each name in the served HTML =====');
const BASE = 'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets';
const words = ['showCustomUi', 'relativeDate', 'customUiMode', 'allowMultipleSelections', 'dropdownStyle', 'DropdownStyle'];
const pageCounts = {};
for (const page of ['cells', 'other']) {
  // Without this header Node asks for any language and the site answers in an arbitrary one.
  const res = await fetch(`${BASE}/${page}`, { headers: { 'accept-language': 'en' } });
  const html = await res.text();
  const counts = Object.fromEntries(words.map((w) => [w, html.split(w).length - 1]));
  pageCounts[page] = counts;
  console.log(`${BASE}/${page}: HTTP ${res.status}, ${html.match(/Last updated\s+[0-9-]+\s+UTC/)?.[0] ?? "no last-updated line found"}`);
  console.log(`  ${JSON.stringify(counts)}`);
}
console.log('(showCustomUi on cells and relativeDate on other are controls: fields those pages do document.)');

// 3. What the head serves.
async function ruleSchema(dir) {
  const child = spawn('node', [`${dir}/dist/sheets/index.js`], {
    env: { ...process.env, GOOGLE_MCP_ACCOUNT: 'agents' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line);
    pending.get(msg.id)?.(msg);
  });
  let id = 0;
  const request = (method, params) =>
    new Promise((resolve) => {
      const myId = ++id;
      pending.set(myId, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: myId, method, params })}\n`);
    });
  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'proof-413', version: '0' } });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  const { tools } = (await request('tools/list', {})).result;
  child.kill();
  return tools.find((t) => t.name === 'set_data_validation').inputSchema.properties.rule;
}
const commit = execFileSync('git', ['-C', headDir, 'rev-parse', 'HEAD']).toString().trim();
const rule = await ruleSchema(headDir);
const condition = rule.properties.condition;
const value = condition.properties.values.items;
const style = value.properties.dropdownStyle;
console.log(`\n===== head ${commit}: set_data_validation inputSchema.properties.rule against the discovery document =====`);

check('discovery revision is 20261215', d.revision === '20261215', d.revision);
check('rule: same property names as DataValidationRule', names(rule).join() === names(S.DataValidationRule).join(), names(rule));
check('rule.condition: same property names as BooleanCondition', names(condition).join() === names(S.BooleanCondition).join(), names(condition));
check('rule.condition.values[]: same property names as ConditionValue', names(value).join() === names(S.ConditionValue).join(), names(value));
check('rule.condition.values[].dropdownStyle: same property names as DropdownStyle', names(style).join() === names(S.DropdownStyle).join(), names(style));
for (const side of names(S.DropdownStyle)) {
  check(`dropdownStyle.${side}: discovery $ref is ColorStyle`, S.DropdownStyle.properties[side].$ref === 'ColorStyle');
  check(`dropdownStyle.${side}: same property names as ColorStyle`, names(style.properties[side]).join() === names(S.ColorStyle).join(), names(style.properties[side]));
}
check('ConditionValue.dropdownStyle: discovery $ref is DropdownStyle, served type is object', S.ConditionValue.properties.dropdownStyle.$ref === 'DropdownStyle' && style.type === 'object');
check('customUiMode: string in both', S.DataValidationRule.properties.customUiMode.type === 'string' && rule.properties.customUiMode.type === 'string');
check(
  'customUiMode: served enum is the discovery enum without CUSTOM_UI_MODE_UNSPECIFIED',
  JSON.stringify(rule.properties.customUiMode.enum) === JSON.stringify(S.DataValidationRule.properties.customUiMode.enum.filter((v) => v !== 'CUSTOM_UI_MODE_UNSPECIFIED')),
  rule.properties.customUiMode.enum,
);
check('allowMultipleSelections: boolean in both', S.BooleanCondition.properties.allowMultipleSelections.type === 'boolean' && condition.properties.allowMultipleSelections.type === 'boolean');
check('the three fields are optional: none is in a served "required" list',
  !(rule.required ?? []).includes('customUiMode') && !(condition.required ?? []).includes('allowMultipleSelections') && !(value.required ?? []).includes('dropdownStyle'),
  { rule: rule.required, condition: condition.required, value: value.required ?? [] });
check('unknown keys are refused at every level the change touches (additionalProperties false)',
  [rule, condition, value, style, ...names(S.DropdownStyle).map((s) => style.properties[s])].every((s) => s.additionalProperties === false));
check('reference pages do not carry the three fields (0 occurrences on both pages)',
  ['cells', 'other'].every((p) => ['customUiMode', 'allowMultipleSelections', 'dropdownStyle', 'DropdownStyle'].every((w) => pageCounts[p][w] === 0)));
check('controls: the pages do carry showCustomUi (cells) and relativeDate (other)', pageCounts.cells.showCustomUi > 0 && pageCounts.other.relativeDate > 0);

console.log(`\n${ok} ok, ${failed} fail`);
process.exit(failed === 0 ? 0 : 1);
