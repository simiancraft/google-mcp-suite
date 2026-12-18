import { describe, expect, it } from 'bun:test';
import { Location } from '../entities/Location.js';
import { Range } from '../entities/Range.js';
import { TableRange } from '../entities/TableRange.js';
import { location, range, tableCellLocation, tableRange } from './address.js';

describe('range and location', () => {
  it('preserves both IDs through ranges and nested table locations', () => {
    const ids = { tabId: 't.2', segmentId: 'h1' };
    const span = { ...ids, startIndex: 0, endIndex: 3 };
    expect(range(Range.parse(span))).toEqual(span);
    const cells = {
      tableCellLocation: {
        tableStartLocation: { ...ids, index: 1 },
        rowIndex: 0,
        columnIndex: 1,
      },
      rowSpan: 1,
      columnSpan: 2,
    };
    expect(tableRange(TableRange.parse(cells))).toEqual(cells);
    expect(location({ index: 1, tabId: undefined })).not.toHaveProperty('tabId');
    expect(range({ startIndex: 1, endIndex: 2, tabId: undefined })).not.toHaveProperty('tabId');
  });

  it('rejects invalid tab IDs and keeps body indices positive on every tab', () => {
    for (const [tabId, index] of [
      ['', 1],
      [2, 1],
      ['t.2', 0],
    ]) {
      expect(Location.safeParse({ tabId, index }).success).toBe(false);
      expect(Range.safeParse({ tabId, startIndex: index, endIndex: 3 }).success).toBe(false);
    }
  });

  it('drop an undefined segmentId and keep a provided one', () => {
    expect(range({ startIndex: 1, endIndex: 5, segmentId: undefined })).toEqual({
      startIndex: 1,
      endIndex: 5,
    });
    expect(range({ startIndex: 0, endIndex: 3, segmentId: 'kix.h1' })).toEqual({
      startIndex: 0,
      endIndex: 3,
      segmentId: 'kix.h1',
    });
    expect(location({ index: 8, segmentId: undefined })).not.toHaveProperty('segmentId');
    expect(location({ index: 0, segmentId: 'kix.f1' })).toEqual({ index: 0, segmentId: 'kix.f1' });
  });

  it('pass undefined through for the optional-location operations', () => {
    expect(range(undefined)).toBeUndefined();
    expect(location(undefined)).toBeUndefined();
  });
});

describe('tableCellLocation', () => {
  it('reconciles the nested table start location', () => {
    const cell = tableCellLocation({
      tableStartLocation: { index: 8, segmentId: undefined },
      rowIndex: 2,
      columnIndex: 1,
    });
    expect(cell).toEqual({ tableStartLocation: { index: 8 }, rowIndex: 2, columnIndex: 1 });
    expect(cell.tableStartLocation).not.toHaveProperty('segmentId');
  });

  it('passes undefined through', () => {
    expect(tableCellLocation(undefined)).toBeUndefined();
  });
});

describe('tableRange', () => {
  it('reconciles the nested cell location two levels down', () => {
    const cells = tableRange({
      tableCellLocation: {
        tableStartLocation: { index: 8, segmentId: undefined },
        rowIndex: 0,
        columnIndex: 0,
      },
      rowSpan: 2,
      columnSpan: 3,
    });
    expect(cells).toEqual({
      tableCellLocation: { tableStartLocation: { index: 8 }, rowIndex: 0, columnIndex: 0 },
      rowSpan: 2,
      columnSpan: 3,
    });
    expect(cells.tableCellLocation?.tableStartLocation).not.toHaveProperty('segmentId');
  });

  it('passes undefined through', () => {
    expect(tableRange(undefined)).toBeUndefined();
  });
});
