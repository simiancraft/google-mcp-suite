import { forGoogle } from '../../lib/optionality.js';

function styleFields(style: object, resetFields: string[] = []) {
  return [...Object.keys(forGoogle(style)), ...resetFields];
}

export function styleMask(style: object, resetFields?: string[]) {
  return styleFields(style, resetFields).join(',');
}

export function validStyleEdit(style: object = {}, resetFields: string[] = []) {
  const fields = styleFields(style, resetFields);
  return fields.length > 0 && new Set(fields).size === fields.length;
}

export const styleEditError = 'Set or reset at least one field. Each field may appear only once.';
