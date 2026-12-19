const MIB = 1024 * 1024;

/**
 * The decoded-size ceiling for base64-in-JSON content transfers: 25 MiB,
 * Gmail's attachment maximum and the suite's de facto boundary for bytes that
 * must buffer whole into a JSON string. Drive's blob paths and Gmail's
 * attachment download enforce it through `assertWithinCap`; Drive's
 * Google-native export paths are exempt, bounded instead by Google's own
 * export cap (about 10 MB).
 */
export const MAX_DOWNLOAD_BYTES = 25 * MIB;

/**
 * A byte cap as prose, one spelling for every error and description:
 * `26214400 bytes (25 MiB)`.
 */
export function capLabel(limit: number): string {
  return `${limit} bytes (${limit / MIB} MiB)`;
}

/**
 * Refuse a size over a cap: `MAX_DOWNLOAD_BYTES` for base64-in-JSON
 * transfers, or a service's own upstream limit. One construction site for
 * every cap error, so the prose cannot drift from the constant; the options
 * object keeps a swapped subject/action unrepresentable. `size` may be
 * Google's string-typed metadata size; a non-finite value passes (the caller
 * re-checks the bytes that actually arrive, which contains a malformed size to
 * a wasted transfer, never an oversize output). `deferral` cites a wing's
 * tracking issue where larger transfers are deferred; `alternative` is a
 * sentence naming the operation that takes a larger transfer, where one ships.
 */
export function assertWithinCap(
  size: number | string | null | undefined,
  options: {
    limit: number;
    subject: string;
    action: string;
    deferral?: `https://${string}`;
    alternative?: string;
  },
): void {
  const byteLength = Number(size ?? 0);
  if (Number.isFinite(byteLength) && byteLength > options.limit) {
    throw new Error(
      `${options.subject} is ${byteLength} bytes; this server caps ${options.action} at ` +
        `${capLabel(options.limit)}.` +
        (options.deferral ? ` Larger transfers are deferred to ${options.deferral}.` : '') +
        (options.alternative ? ` ${options.alternative}` : ''),
    );
  }
}
