import { describe, expect, it } from 'bun:test';
import {
  failedReadStates,
  LATEST_INSTANT,
  newestThreadMessage,
  precedesReadState,
  READ_STATE_MASK,
  requestedInstant,
  spaceReadStateName,
  threadReadStateName,
} from './read-state.js';

describe('read state names', () => {
  it('addresses the calling user only, by the me alias', () => {
    expect(spaceReadStateName('spaces/ABC-1_x')).toBe('users/me/spaces/ABC-1_x/spaceReadState');
    expect(threadReadStateName('spaces/ABC/threads/T-1_x')).toBe(
      'users/me/spaces/ABC/threads/T-1_x/threadReadState',
    );
  });

  it('refuses anything but one conversation resource name', () => {
    for (const id of [
      '',
      'ABC',
      'spaces/',
      'spaces/ABC/',
      'spaces/ABC/threads/T',
      'users/me/spaces/ABC',
      'users/1/spaces/ABC/spaceReadState',
      'spaces/A B',
      'spaces/ABC?x=1',
    ]) {
      expect(() => spaceReadStateName(id)).toThrow('conversationId must be');
    }
  });

  it('refuses anything but one thread resource name', () => {
    for (const id of [
      '',
      'spaces/ABC',
      'spaces/ABC/threads/',
      'spaces/ABC/threads/T/',
      'spaces/ABC/messages/M',
      'spaces//threads/T',
      'users/me/spaces/ABC/threads/T',
      'users/1/spaces/ABC/threads/T/threadReadState',
      'spaces/ABC/threads/T OR true',
    ]) {
      expect(() => threadReadStateName(id)).toThrow('threadId must be');
      expect(() => newestThreadMessage(id)).toThrow('threadId must be');
    }
  });
});

describe('newestThreadMessage', () => {
  it('lists one message of the thread, newest first, in the thread’s own space', () => {
    expect(newestThreadMessage('spaces/ABC/threads/T-1')).toEqual({
      parent: 'spaces/ABC',
      filter: 'thread.name = spaces/ABC/threads/T-1',
      orderBy: 'create_time DESC',
      pageSize: 1,
    });
  });
});

const REFUSED =
  'lastReadTime must be an RFC 3339 timestamp from 0001-01-01T00:00:00Z through 9999-12-31T23:59:59.999999999Z.';

describe('requestedInstant', () => {
  it('reads seconds and nanoseconds from every documented RFC 3339 form', () => {
    const cases: [string, number, number][] = [
      ['1970-01-01T00:00:00Z', 0, 0],
      ['2014-10-02T15:01:23Z', 1412262083, 0],
      ['2014-10-02T15:01:23.045123456Z', 1412262083, 45123456],
      ['2014-10-02T15:01:23.5Z', 1412262083, 500000000],
      ['2014-10-02T15:01:23.045Z', 1412262083, 45000000],
      ['2014-10-02T15:01:23.045123Z', 1412262083, 45123000],
      ['2014-10-02T15:01:23.000000001Z', 1412262083, 1],
      ['2014-10-02T15:01:23+05:30', 1412262083 - 19800, 0],
      ['2014-10-02T15:01:23-08:00', 1412262083 + 28800, 0],
      ['2014-10-02T15:01:23.25+00:00', 1412262083, 250000000],
      ['2014-10-02T15:01:23-00:00', 1412262083, 0],
      ['2014-10-02T00:00:00+23:59', 1412208000 - 86340, 0],
      ['2024-02-29T12:00:00Z', 1709208000, 0],
      // Before the epoch the fraction still counts forward from the whole second below it.
      ['1969-12-31T23:59:59.5Z', -1, 500000000],
      ['1969-12-31T23:59:59Z', -1, 0],
      ['1970-01-01T00:00:00+00:01', -60, 0],
      // Both ends of the Timestamp range, as written and as reached through an offset.
      ['0001-01-01T00:00:00Z', -62135596800, 0],
      ['0001-01-01T01:00:00+01:00', -62135596800, 0],
      ['0001-01-01T00:00:00-00:01', -62135596740, 0],
      [LATEST_INSTANT, 253402300799, 0],
      ['9999-12-31T23:59:59.999999999Z', 253402300799, 999999999],
      ['9999-12-31T22:59:59-01:00', 253402300799, 0],
      ['9999-12-31T23:59:59+00:01', 253402300739, 0],
    ];
    for (const [timestamp, seconds, nanos] of cases) {
      expect(requestedInstant(timestamp)).toEqual({ seconds, nanos });
    }
  });

  it('refuses anything that is not an RFC 3339 timestamp', () => {
    for (const timestamp of [
      '',
      'now',
      '2014-10-02',
      '2014-10-02T15:01:23',
      '2014-10-02 15:01:23Z',
      '2014-10-02t15:01:23z',
      '2014-10-02T15:01Z',
      '2014-10-02T15:01:23.Z',
      '2014-10-02T15:01:23.0451234567Z',
      '2014-10-02T15:01:23+0530',
      '2014-10-02T15:01:23+05',
      '2014-10-02T15:01:23+24:00',
      '2014-10-02T15:01:23+05:60',
      '2014-10-02T15:01:23Z+05:30',
      '2014-13-02T15:01:23Z',
      '2014-00-02T15:01:23Z',
      '2023-02-29T00:00:00Z',
      '2014-02-30T15:01:23Z',
      '2014-04-31T15:01:23Z',
      '2014-10-02T24:00:00Z',
      '2014-10-02T15:60:00Z',
      '2016-12-31T23:59:60Z',
      '14-10-02T15:01:23Z',
      '12014-10-02T15:01:23Z',
      ' 2014-10-02T15:01:23Z',
      '2014-10-02T15:01:23Z\n',
      '1412262083',
    ]) {
      expect(() => requestedInstant(timestamp)).toThrow(REFUSED);
    }
  });

  it('refuses an instant its offset carries outside the Timestamp range', () => {
    for (const timestamp of [
      // Before 0001-01-01T00:00:00Z once the offset is subtracted.
      '0001-01-01T00:00:00+01:00',
      '0001-01-01T00:00:00+00:01',
      '0001-01-01T00:59:59.999999999+01:00',
      '0001-01-01T23:58:59+23:59',
      // After 9999-12-31T23:59:59Z once the offset is added.
      '9999-12-31T23:59:59-01:00',
      '9999-12-31T23:59:59-00:01',
      '9999-12-31T23:59:59.999999999-00:01',
      '9999-12-31T00:01:00-23:59',
    ]) {
      expect(() => requestedInstant(timestamp)).toThrow(REFUSED);
    }
  });

  it('refuses year zero, whatever its offset', () => {
    for (const timestamp of [
      '0000-01-01T00:00:00Z',
      '0000-12-31T23:59:59Z',
      '0000-12-31T23:59:59.999999999Z',
      '0000-06-15T12:00:00+05:30',
      // Its instant is 0001-01-01T23:58:59Z, yet the written year is still refused.
      '0000-12-31T23:59:59-23:59',
    ]) {
      expect(() => requestedInstant(timestamp)).toThrow(REFUSED);
    }
  });
});

describe('precedesReadState', () => {
  const precedes = (requested: string, lastReadTime: string) =>
    precedesReadState(requestedInstant(requested), { lastReadTime });

  it('is true only for a strictly earlier instant, down to one nanosecond', () => {
    expect(precedes('2026-01-01T00:00:00Z', '2026-01-01T00:00:01Z')).toBe(true);
    expect(precedes('2026-01-01T00:00:00.999999999Z', '2026-01-01T00:00:01Z')).toBe(true);
    expect(precedes('2026-01-01T00:00:00.000000001Z', '2026-01-01T00:00:00.000000002Z')).toBe(true);
    expect(precedes('2026-01-01T00:00:00.000000002Z', '2026-01-01T00:00:00.000000001Z')).toBe(
      false,
    );
    expect(precedes('2026-01-01T00:00:01Z', '2026-01-01T00:00:00.999999999Z')).toBe(false);
    expect(precedes('2026-01-01T00:00:01Z', '2026-01-01T00:00:00Z')).toBe(false);
  });

  it('lets whole seconds outrank the fraction in either direction', () => {
    expect(precedes('2026-01-01T00:00:00.9Z', '2026-01-01T00:00:01.1Z')).toBe(true);
    expect(precedes('2026-01-01T00:00:01.1Z', '2026-01-01T00:00:00.9Z')).toBe(false);
    expect(precedes('1969-12-31T23:59:59.9Z', '1970-01-01T00:00:00Z')).toBe(true);
    expect(precedes('1970-01-01T00:00:00Z', '1969-12-31T23:59:59.9Z')).toBe(false);
  });

  it('treats the same instant as a tie whatever its spelling', () => {
    const same = [
      '2026-01-01T12:00:00Z',
      '2026-01-01T12:00:00.000Z',
      '2026-01-01T12:00:00.000000000Z',
      '2026-01-01T17:30:00+05:30',
      '2026-01-01T04:00:00.000000-08:00',
      '2026-01-02T11:59:00+23:59',
    ];
    for (const requested of same) {
      for (const current of same) {
        expect(precedes(requested, current)).toBe(false);
      }
    }
  });

  it('compares instants, not offsets or clock digits', () => {
    // 12:00 at +05:30 is 06:30Z, before 07:00Z although its digits read later.
    expect(precedes('2026-01-01T12:00:00+05:30', '2026-01-01T07:00:00Z')).toBe(true);
    expect(precedes('2026-01-01T07:00:00Z', '2026-01-01T12:00:00+05:30')).toBe(false);
    expect(precedes('2026-01-01T12:00:00.000000001+05:30', '2026-01-01T06:30:00Z')).toBe(false);
    expect(precedes('2026-01-01T06:30:00Z', '2026-01-01T12:00:00.000000001+05:30')).toBe(true);
  });

  it('compares both ends of the Timestamp range', () => {
    expect(precedes('0001-01-01T00:00:00Z', '2026-01-01T00:00:00Z')).toBe(true);
    expect(precedes('0001-01-01T00:00:00Z', '0001-01-01T01:00:00+01:00')).toBe(false);
    expect(precedes('2026-01-01T00:00:00Z', LATEST_INSTANT)).toBe(true);
    expect(precedes(LATEST_INSTANT, '9999-12-31T23:59:59.999999999Z')).toBe(true);
    expect(precedes('9999-12-31T23:59:59.999999999Z', LATEST_INSTANT)).toBe(false);
    expect(precedes('9999-12-31T22:59:59-01:00', LATEST_INSTANT)).toBe(false);
  });

  it('reads only lastReadTime from the current state', () => {
    const requested = requestedInstant('2026-01-01T00:00:00Z');
    const name = 'users/1/spaces/ABC/spaceReadState';
    expect(precedesReadState(requested, { name, lastReadTime: '2026-01-02T00:00:00Z' })).toBe(true);
    expect(precedesReadState(requested, { name, lastReadTime: '2025-12-31T00:00:00Z' })).toBe(
      false,
    );
  });

  it('refuses a current state without a usable timestamp instead of assuming one', () => {
    const requested = requestedInstant('2026-01-01T00:00:00Z');
    for (const current of [
      {},
      { name: 'users/1/spaces/ABC/spaceReadState' },
      { lastReadTime: null },
      { lastReadTime: '' },
      { lastReadTime: 'never' },
      { lastReadTime: '2026-01-01' },
      // Outside the Timestamp range, so not a boundary anything can be compared with.
      { lastReadTime: '0001-01-01T00:00:00+01:00' },
      { lastReadTime: '9999-12-31T23:59:59-01:00' },
      { lastReadTime: '0000-01-01T00:00:00Z' },
    ]) {
      expect(() => precedesReadState(requested, current)).toThrow('nothing was changed');
    }
  });
});

describe('failedReadStates', () => {
  it('is empty for no IDs and for IDs that all succeed', async () => {
    const seen: string[] = [];
    const mark = async (id: string) => {
      seen.push(id);
    };
    expect(await failedReadStates([], mark)).toEqual({});
    expect(seen).toEqual([]);
    expect(await failedReadStates(['a', 'b'], mark)).toEqual({});
    expect(seen).toEqual(['a', 'b']);
  });

  it('keys each failure by its zero-based position and keeps going, in order', async () => {
    const seen: string[] = [];
    const failed = await failedReadStates(['a', 'b', 'c', 'b', 'e'], async (id) => {
      seen.push(id);
      if (id === 'b') throw new Error('not found');
      if (id === 'e') throw 'plain';
    });
    expect(failed).toEqual({ 1: 'not found', 3: 'not found', 4: 'plain' });
    expect(Object.keys(failed)).toEqual(['1', '3', '4']);
    expect(seen).toEqual(['a', 'b', 'c', 'b', 'e']);
  });

  it('reports every item when all of them fail', async () => {
    const failed = await failedReadStates(['a', 'b'], async (id) => {
      throw new Error(`denied ${id}`);
    });
    expect(failed).toEqual({ 0: 'denied a', 1: 'denied b' });
  });

  it('lets stale credentials propagate instead of recording them per item', async () => {
    const stale = Object.assign(new Error('invalid_grant'), {
      response: { data: { error: 'invalid_grant' } },
    });
    const seen: string[] = [];
    const run = failedReadStates(['a', 'b', 'c'], async (id) => {
      seen.push(id);
      if (id === 'b') throw stale;
    });
    await expect(run).rejects.toBe(stale);
    expect(seen).toEqual(['a', 'b']);
  });
});

it('pins the write mask and the coerced latest instant', () => {
  expect(READ_STATE_MASK).toBe('last_read_time');
  expect(LATEST_INSTANT).toBe('9999-12-31T23:59:59Z');
});
