import type { Optional } from '../../lib/optionality.js';

/** REST replaces arrays wholesale. Keep the original objects, including unkeyed entries. */
export function applyEventDeltas<T>(
  current: T[],
  added: Optional<T[]>,
  removed: Optional<string[]>,
  key: (entry: T) => string | null | undefined,
): T[] {
  const drop = new Set(removed);
  const kept = current.filter((entry) => {
    const id = key(entry);
    return id == null || !drop.has(id);
  });
  const present = new Set(kept.map(key));
  for (const entry of added ?? []) {
    const id = key(entry);
    if (present.has(id)) continue;
    present.add(id);
    kept.push(entry);
  }
  return kept;
}
