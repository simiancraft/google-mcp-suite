/**
 * Narrow a REST value onto an entity enum: the projection-side policy for
 * Google's output enums (EXTENDING.md, "Enum policy"). Unknown and `*_UNSPECIFIED` values drop
 * to `undefined` (the field goes absent) rather than passing through untyped
 * or being coerced to a wrong-but-valid value. Numeric closed sets (an entity's
 * `z.literal([...])` values) narrow the same way.
 */
export function narrow<T extends string | number>(
  value: string | number | null | undefined,
  allowed: readonly T[],
): T | undefined {
  // find() narrows without a cast: null/undefined never match a T.
  return allowed.find((v) => v === value);
}
