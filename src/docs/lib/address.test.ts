import { describe, expect, it } from 'bun:test';
import { location, range, tableCellLocation, tableRange } from './address.js';

describe('range and location', () => {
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
