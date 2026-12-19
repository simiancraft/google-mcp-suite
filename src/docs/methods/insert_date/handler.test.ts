import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { handler } from './handler.js';
import { schema } from './schema.js';

const timestamp = '2028-02-29T00:01:02.123456789Z';

describe('insert_date', () => {
  for (const { address, expected, dateElementProperties } of [
    {
      address: { index: 7 },
      expected: { location: { index: 7 } },
      dateElementProperties: {
        timestamp,
        timeZoneId: 'America/New_York',
        locale: 'en-GB',
        dateFormat: 'DATE_FORMAT_ISO8601',
        timeFormat: 'TIME_FORMAT_HOUR_MINUTE_TIMEZONE',
      },
    },
    {
      address: { index: 0, segmentId: 'header', tabId: 't.2' },
      expected: { location: { index: 0, segmentId: 'header', tabId: 't.2' } },
      dateElementProperties: { timestamp },
    },
    {
      address: { segmentId: 'footer', tabId: 't.2' },
      expected: { endOfSegmentLocation: { segmentId: 'footer', tabId: 't.2' } },
      dateElementProperties: { timestamp },
    },
    {
      address: { index: 1, segmentId: '' },
      expected: { location: { index: 1, segmentId: '' } },
      dateElementProperties: { timestamp },
    },
    {
      address: {},
      expected: { endOfSegmentLocation: {} },
      dateElementProperties: { timestamp },
    },
  ]) {
    it(`preserves the instant and display settings at ${JSON.stringify(expected)}`, async () => {
      const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
      const docs = {
        documents: {
          batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
            calls.push(params);
            return { data: { documentId: 'D1', writeControl: { requiredRevisionId: 'rev-2' } } };
          },
        },
      } as unknown as docs_v1.Docs;
      const result = await handler(
        docs,
        schema.input.parse({ documentId: 'D1', ...address, dateElementProperties }),
      );
      expect(JSON.parse(JSON.stringify(calls))).toEqual([
        {
          documentId: 'D1',
          requestBody: { requests: [{ insertDate: { dateElementProperties, ...expected } }] },
        },
      ]);
      expect(schema.output.parse(result)).toEqual({ documentId: 'D1', revisionId: 'rev-2' });
    });
  }

  it('rejects missing, invalid, and output-only date properties', () => {
    for (const dateElementProperties of [
      undefined,
      {},
      { timestamp: '2027-02-29T00:00:00Z' },
      { timestamp: '2028-02-29' },
      { timestamp: '2028-02-29T00:00:00' },
      { timestamp: '2028-02-29T00:00:00.1234567890Z' },
      { timestamp, displayText: 'Today' },
      { timestamp, dateFormat: 'DATE_FORMAT_CUSTOM' },
      { timestamp, timeFormat: 'HH:mm' },
      { timestamp, locale: 'xx' },
      { timestamp, timeZoneId: 'Mars/Base' },
    ]) {
      expect(schema.input.safeParse({ documentId: 'D1', dateElementProperties }).success).toBe(
        false,
      );
    }
  });

  it('rejects index zero for both omitted and empty body segment IDs', () => {
    for (const address of [{ index: 0 }, { index: 0, segmentId: '' }]) {
      const input = { documentId: 'D1', dateElementProperties: { timestamp }, ...address };
      expect(schema.input.safeParse(input).success).toBe(false);
    }
  });
});
