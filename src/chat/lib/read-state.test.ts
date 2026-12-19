import { describe, expect, it } from 'bun:test';
import {
  failedReadStates,
  LATEST_INSTANT,
  newestThreadMessage,
  READ_STATE_MASK,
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
