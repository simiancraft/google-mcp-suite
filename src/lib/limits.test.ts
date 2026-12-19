import { describe, expect, it } from 'bun:test';
import { assertWithinCap, capLabel, MAX_DOWNLOAD_BYTES } from './limits.js';

describe('MAX_DOWNLOAD_BYTES', () => {
  it('is 25 MiB', () => {
    expect(MAX_DOWNLOAD_BYTES).toBe(26214400);
  });
});

describe('capLabel', () => {
  it('spells a cap in bytes, then MiB', () => {
    expect(capLabel(MAX_DOWNLOAD_BYTES)).toBe('26214400 bytes (25 MiB)');
    expect(capLabel(35 * 1024 * 1024)).toBe('36700160 bytes (35 MiB)');
  });
});

describe('assertWithinCap', () => {
  const reads = { limit: MAX_DOWNLOAD_BYTES, subject: 'File', action: 'reads' };

  it('passes sizes at or under the cap, including string metadata sizes', () => {
    expect(() => assertWithinCap(MAX_DOWNLOAD_BYTES, reads)).not.toThrow();
    expect(() => assertWithinCap('1024', reads)).not.toThrow();
    expect(() => assertWithinCap(null, reads)).not.toThrow();
  });

  it('refuses oversize transfers, deriving the label and citing the deferral', () => {
    expect(() =>
      assertWithinCap(MAX_DOWNLOAD_BYTES + 1, {
        limit: MAX_DOWNLOAD_BYTES,
        subject: 'File content',
        action: 'content reads',
        deferral: 'https://github.com/simiancraft/google-mcp-suite/issues/38',
      }),
    ).toThrow(
      /File content is 26214401 bytes; this server caps content reads at 26214400 bytes \(25 MiB\)\. Larger transfers are deferred to https:\/\/github\.com/,
    );
  });

  it('ends with the alternative it is given, in place of a deferral', () => {
    expect(() =>
      assertWithinCap(MAX_DOWNLOAD_BYTES + 1, {
        limit: MAX_DOWNLOAD_BYTES,
        subject: 'File',
        action: 'content reads',
        alternative: 'download_file saves a larger file to a local path.',
      }),
    ).toThrow(
      /^File is 26214401 bytes; this server caps content reads at 26214400 bytes \(25 MiB\)\. download_file saves a larger file to a local path\.$/,
    );
  });

  it('omits the deferral sentence when none applies', () => {
    expect(() =>
      assertWithinCap('99999999', {
        limit: MAX_DOWNLOAD_BYTES,
        subject: 'Attachment',
        action: 'base64 transfers',
      }),
    ).toThrow(/\(25 MiB\)\.$/);
  });

  it('applies the limit it is given', () => {
    const uploads = { limit: 2 * 1024 * 1024, subject: 'The upload', action: 'uploads' };
    expect(() => assertWithinCap(2097152, uploads)).not.toThrow();
    expect(() => assertWithinCap(2097153, uploads)).toThrow(
      'The upload is 2097153 bytes; this server caps uploads at 2097152 bytes (2 MiB).',
    );
  });

  it('lets a non-finite metadata size pass to the post-fetch re-check', () => {
    expect(() => assertWithinCap('not-a-size', reads)).not.toThrow();
  });
});
