import { describe, expect, it } from 'bun:test';
import { Conversation } from '../entities/Conversation.js';
import {
  conversationSearch,
  isNotFound,
  joinedHumanEmails,
  matchesSpaceName,
  projectConversation,
} from './conversation.js';

const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

describe('projectConversation', () => {
  it('projects a named space under the hosted names', () => {
    const result = projectConversation({
      name: 'spaces/AAA',
      displayName: 'Launch Team',
      spaceType: 'SPACE',
      lastActiveTime: '2026-12-01T10:00:00Z',
      // Fields the Conversation contract does not publish are left behind.
      createTime: '2026-01-01T00:00:00Z',
      spaceThreadingState: 'THREADED_MESSAGES',
      externalUserAllowed: true,
    });
    expect(Conversation.parse(result)).toStrictEqual({
      conversationId: 'spaces/AAA',
      displayName: 'Launch Team',
      conversationType: 'NAMED_SPACE',
      lastActiveTimestamp: '2026-12-01T10:00:00Z',
    });
  });

  it('maps every concrete REST space type', () => {
    const types = ['SPACE', 'GROUP_CHAT', 'DIRECT_MESSAGE'];
    expect(types.map((spaceType) => projectConversation({ spaceType }).conversationType)).toEqual([
      'NAMED_SPACE',
      'GROUP_CHAT',
      'DIRECT_MESSAGE',
    ]);
  });

  it('drops unspecified and unknown space types instead of coercing them', () => {
    // NAMED_SPACE is the hosted word, never a REST value, and the deprecated `type` is not read.
    for (const spaceType of ['SPACE_TYPE_UNSPECIFIED', 'ROOM', 'space', '', null]) {
      const result = projectConversation({ spaceType, type: 'ROOM' });
      expect(plain(Conversation.parse(result))).toEqual({});
    }
  });

  it('leaves every absent or null field out', () => {
    expect(plain(Conversation.parse(projectConversation({})))).toEqual({});
    const nulls = { name: null, displayName: null, spaceType: null, lastActiveTime: null };
    expect(plain(Conversation.parse(projectConversation(nulls)))).toEqual({});
  });

  it('keeps a direct message that has no display name', () => {
    const result = projectConversation({ name: 'spaces/DM1', spaceType: 'DIRECT_MESSAGE' });
    expect(plain(Conversation.parse(result))).toEqual({
      conversationId: 'spaces/DM1',
      conversationType: 'DIRECT_MESSAGE',
    });
    expect(projectConversation({ name: 'spaces/DM1', displayName: '' }).displayName).toBe('');
  });
});

describe('matchesSpaceName', () => {
  it('matches a case-insensitive substring anywhere in the name', () => {
    expect(matchesSpaceName('Q4 Launch Team', 'launch')).toBe(true);
    expect(matchesSpaceName('Q4 Launch Team', 'Q4')).toBe(true);
    expect(matchesSpaceName('Q4 Launch Team', 'TEAM')).toBe(true);
    expect(matchesSpaceName('q4 launch team', 'h T')).toBe(true);
    expect(matchesSpaceName('Q4 Launch Team', 'Q4 Launch Team')).toBe(true);
  });

  it('does not match text that is absent, split, or longer than the name', () => {
    expect(matchesSpaceName('Q4 Launch Team', 'lunch')).toBe(false);
    expect(matchesSpaceName('Q4 Launch Team', 'Q4Launch')).toBe(false);
    expect(matchesSpaceName('Q4', 'Q4 Launch')).toBe(false);
  });

  it('matches every name, even a missing one, when the query is empty', () => {
    for (const name of ['Q4 Launch Team', '', null, undefined]) {
      expect(matchesSpaceName(name, undefined)).toBe(true);
      expect(matchesSpaceName(name, '')).toBe(true);
    }
  });

  it('never matches a missing name against a real query', () => {
    for (const name of ['', null, undefined]) {
      expect(matchesSpaceName(name, 'launch')).toBe(false);
    }
  });
});

describe('conversationSearch', () => {
  it('searches named spaces when no participant is given', () => {
    expect(conversationSearch({})).toEqual({ kind: 'namedSpaces' });
    expect(conversationSearch({ participants: [] })).toEqual({ kind: 'namedSpaces' });
    expect(
      conversationSearch({ pageToken: 'g1', discoverableSpaces: false, pendingInvites: false }),
    ).toEqual({ kind: 'namedSpaces' });
  });

  it('looks up the direct message for one participant, by email alias', () => {
    expect(conversationSearch({ participants: ['Sam@Example.org'] })).toEqual({
      kind: 'directMessage',
      name: 'users/sam@example.org',
    });
  });

  it('counts one person named twice as one participant', () => {
    expect(
      conversationSearch({ participants: ['sam@example.org', 'SAM@example.org'], pageToken: '' }),
    ).toEqual({ kind: 'directMessage', name: 'users/sam@example.org' });
  });

  it('scans group chats for several participants, lowercased and deduplicated', () => {
    expect(
      conversationSearch({
        participants: ['Sam@example.org', 'kim@example.org', 'sam@example.org'],
        pageToken: 'g1',
      }),
    ).toEqual({ kind: 'groupChats', peers: ['sam@example.org', 'kim@example.org'] });
  });

  it('refuses a participant that is not one email address', () => {
    for (const participant of ['', 'Sam', 'users/123', 'a@b.c, d@e.f', 'a/b@c.d', 'a@b@c']) {
      expect(() => conversationSearch({ participants: ['kim@example.org', participant] })).toThrow(
        'Each participants entry must be a single email address.',
      );
    }
  });

  it('refuses the development modes together', () => {
    expect(() => conversationSearch({ discoverableSpaces: true, pendingInvites: true })).toThrow(
      'discoverableSpaces and pendingInvites are mutually exclusive.',
    );
    expect(() =>
      conversationSearch({
        discoverableSpaces: true,
        pendingInvites: true,
        participants: ['sam@example.org'],
      }),
    ).toThrow('discoverableSpaces and pendingInvites are mutually exclusive.');
  });

  it('refuses a development mode combined with participants', () => {
    const participants = ['sam@example.org'];
    expect(() => conversationSearch({ discoverableSpaces: true, participants })).toThrow(
      'discoverableSpaces and participants are mutually exclusive.',
    );
    expect(() => conversationSearch({ pendingInvites: true, participants })).toThrow(
      'pendingInvites and participants are mutually exclusive.',
    );
  });

  it('refuses each development mode on its own as unsupported', () => {
    expect(() => conversationSearch({ discoverableSpaces: true })).toThrow(
      'discoverableSpaces is not supported',
    );
    expect(() => conversationSearch({ discoverableSpaces: true, participants: [] })).toThrow(
      'discoverableSpaces is not supported',
    );
    expect(() => conversationSearch({ pendingInvites: true })).toThrow(
      'pendingInvites is not supported',
    );
  });

  it('refuses a page token for a direct message lookup', () => {
    expect(() =>
      conversationSearch({ participants: ['sam@example.org'], pageToken: 'g1' }),
    ).toThrow('pageToken is not valid with a single participant');
  });
});

describe('joinedHumanEmails', () => {
  it('returns the lowercased emails of joined people', () => {
    expect(
      joinedHumanEmails([
        { member: { type: 'HUMAN', email: 'Sam@Example.org' }, state: 'JOINED' },
        { member: { type: 'HUMAN', email: 'kim@example.org', name: 'users/2' }, state: 'JOINED' },
      ]),
    ).toEqual(['sam@example.org', 'kim@example.org']);
  });

  it('leaves out invited members, apps, groups, and people without a visible email', () => {
    expect(
      joinedHumanEmails([
        { member: { type: 'HUMAN', email: 'invited@example.org' }, state: 'INVITED' },
        { member: { type: 'HUMAN', email: 'gone@example.org' }, state: 'NOT_A_MEMBER' },
        { member: { type: 'HUMAN', email: 'stateless@example.org' } },
        { member: { type: 'BOT', email: 'bot@example.org' }, state: 'JOINED' },
        { member: { email: 'typeless@example.org' }, state: 'JOINED' },
        { member: { type: 'HUMAN', name: 'users/3' }, state: 'JOINED' },
        { member: { type: 'HUMAN', email: null }, state: 'JOINED' },
        { member: { type: 'HUMAN', email: '' }, state: 'JOINED' },
        { groupMember: { name: 'groups/G' }, state: 'JOINED' },
        { state: 'JOINED' },
        {},
      ]),
    ).toEqual([]);
    expect(joinedHumanEmails([])).toEqual([]);
  });
});

describe('isNotFound', () => {
  it('recognizes HTTP 404 on the error or on its response', () => {
    expect(isNotFound(Object.assign(new Error('missing'), { status: 404 }))).toBe(true);
    expect(isNotFound({ response: { status: 404 } })).toBe(true);
  });

  it('rejects every other status and anything that is not an error object', () => {
    expect(isNotFound(Object.assign(new Error('denied'), { status: 403 }))).toBe(false);
    expect(isNotFound({ status: 403, response: { status: 404 } })).toBe(false);
    expect(isNotFound({ response: { status: 500 } })).toBe(false);
    expect(isNotFound({ status: '404' })).toBe(false);
    expect(isNotFound(new Error('NOT_FOUND'))).toBe(false);
    for (const value of [null, undefined, 404, 'NOT_FOUND']) {
      expect(isNotFound(value)).toBe(false);
    }
  });
});
