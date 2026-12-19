import { describe, expect, it } from 'bun:test';
import { Conversation } from '../entities/Conversation.js';
import {
  conversationCreation,
  conversationSearch,
  exactGroupChat,
  isNotFound,
  joinedHumanEmails,
  matchesSpaceName,
  projectConversation,
  reusableConversation,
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

const member = (email: string) => ({ member: { name: `users/${email}`, type: 'HUMAN' } });
const emails = (count: number) => Array.from({ length: count }, (_, i) => `p${i}@example.org`);

describe('conversationCreation', () => {
  it('sets up a named space from a display name alone', () => {
    expect(conversationCreation({ displayName: 'Launch' })).toStrictEqual({
      existing: { kind: 'none' },
      setup: { space: { spaceType: 'SPACE', displayName: 'Launch' } },
      history: undefined,
    });
  });

  it('carries the description, external access, members, and history of a named space', () => {
    expect(
      conversationCreation({
        displayName: 'Launch',
        description: 'Q4 plans',
        externalUserAllowed: true,
        members: ['sam@example.org', 'kim@example.org'],
        historyOn: false,
      }),
    ).toStrictEqual({
      existing: { kind: 'none' },
      setup: {
        space: {
          spaceType: 'SPACE',
          displayName: 'Launch',
          spaceDetails: { description: 'Q4 plans' },
          externalUserAllowed: true,
        },
        memberships: [member('sam@example.org'), member('kim@example.org')],
      },
      history: 'HISTORY_OFF',
    });
  });

  it('omits external access unless it is true, and an empty description or member list', () => {
    for (const externalUserAllowed of [false, undefined]) {
      const { setup } = conversationCreation({
        displayName: 'Launch',
        description: '',
        externalUserAllowed,
        members: [],
      });
      expect(setup).toStrictEqual({ space: { spaceType: 'SPACE', displayName: 'Launch' } });
    }
  });

  it('never looks for an existing named space, with or without history', () => {
    for (const historyOn of [true, false, undefined]) {
      const { existing } = conversationCreation({ displayName: 'Launch', historyOn });
      expect(existing).toEqual({ kind: 'none' });
    }
  });

  it('maps historyOn to the two history states and its absence to none', () => {
    const history = (historyOn?: boolean) =>
      conversationCreation({ displayName: 'Launch', historyOn }).history;
    expect([history(true), history(false), history()]).toEqual([
      'HISTORY_ON',
      'HISTORY_OFF',
      undefined,
    ]);
  });

  it('accepts a display name of 128 characters and a description of 4096, counted by code point', () => {
    const displayName = '😀'.repeat(128);
    const description = '😀'.repeat(4096);
    expect(conversationCreation({ displayName, description }).setup.space).toEqual({
      spaceType: 'SPACE',
      displayName,
      spaceDetails: { description },
    });
  });

  it('refuses a display name or description past its limit', () => {
    expect(() => conversationCreation({ displayName: 'x'.repeat(129) })).toThrow(
      'displayName allows at most 128 characters.',
    );
    expect(() =>
      conversationCreation({ displayName: 'Launch', description: 'x'.repeat(4097) }),
    ).toThrow('description allows at most 4096 characters.');
  });

  it('sets up a direct message with one member, relying on setup to return an existing one', () => {
    expect(conversationCreation({ members: ['Sam@Example.org'] })).toStrictEqual({
      existing: { kind: 'none' },
      setup: {
        space: { spaceType: 'DIRECT_MESSAGE', singleUserBotDm: false },
        memberships: [member('sam@example.org')],
      },
      history: undefined,
    });
  });

  it('looks up the direct message first when a history state is asked for', () => {
    for (const [historyOn, history] of [
      [true, 'HISTORY_ON'],
      [false, 'HISTORY_OFF'],
    ] as const) {
      const creation = conversationCreation({ members: ['sam@example.org'], historyOn });
      expect(creation.existing).toEqual({ kind: 'directMessage', name: 'users/sam@example.org' });
      expect(creation.history).toBe(history);
    }
  });

  it('counts one person named twice as one member', () => {
    const { existing, setup } = conversationCreation({
      members: ['sam@example.org', 'SAM@example.org'],
      historyOn: true,
    });
    expect(existing).toEqual({ kind: 'directMessage', name: 'users/sam@example.org' });
    expect(setup.memberships).toEqual([member('sam@example.org')]);
  });

  it('sets up a group chat with 2 to 20 members and always looks for an existing one', () => {
    for (const count of [2, 20]) {
      for (const historyOn of [true, undefined]) {
        const creation = conversationCreation({ members: emails(count), historyOn });
        const users = emails(count).map((email) => `users/${email}`);
        expect(creation.existing).toEqual({ kind: 'groupChats', users });
        expect(creation.setup).toStrictEqual({
          space: { spaceType: 'GROUP_CHAT' },
          memberships: emails(count).map(member),
        });
      }
    }
  });

  it('treats an empty display name as absent', () => {
    expect(conversationCreation({ displayName: '', members: emails(2) }).setup.space).toEqual({
      spaceType: 'GROUP_CHAT',
    });
  });

  it('refuses more than 20 unique members, for every kind of conversation', () => {
    for (const displayName of ['Launch', undefined]) {
      expect(() => conversationCreation({ displayName, members: emails(21) })).toThrow(
        'members allows at most 20 unique email addresses',
      );
    }
    // 21 entries naming 20 people are within the limit.
    const members = [...emails(20), 'P0@example.org'];
    expect(conversationCreation({ members }).setup.memberships).toHaveLength(20);
  });

  it('refuses a member that is not one email address', () => {
    for (const email of ['', 'sam', 'users/sam@example.org', 'sam@example.org, kim@example.org']) {
      expect(() => conversationCreation({ displayName: 'Launch', members: [email] })).toThrow(
        'Each members entry must be a single email address.',
      );
    }
  });

  it('refuses a description or external access without a display name', () => {
    for (const args of [
      { description: 'Q4 plans' },
      { externalUserAllowed: true },
      { description: 'Q4 plans', externalUserAllowed: true, displayName: '' },
    ]) {
      expect(() => conversationCreation({ ...args, members: ['sam@example.org'] })).toThrow(
        'description and externalUserAllowed apply only to a named space',
      );
    }
  });

  it('allows external access set to false without a display name', () => {
    const creation = conversationCreation({
      members: ['sam@example.org'],
      externalUserAllowed: false,
      description: '',
    });
    expect(creation.setup.space).toEqual({ spaceType: 'DIRECT_MESSAGE', singleUserBotDm: false });
  });

  it('refuses a call with neither a display name nor members', () => {
    for (const args of [{}, { members: [] }, { displayName: '' }, { historyOn: true }]) {
      expect(() => conversationCreation(args)).toThrow('Provide displayName, members, or both.');
    }
  });
});

describe('exactGroupChat', () => {
  const chat = (id: string, people: number) => ({
    name: `spaces/${id}`,
    membershipCount: { joinedDirectHumanUserCount: people },
  });

  it('returns the first chat whose head count is the caller plus the others', () => {
    expect(exactGroupChat([chat('SUB', 2), chat('AAA', 3), chat('BBB', 3)], 2)).toEqual(
      chat('AAA', 3),
    );
  });

  it('passes over chats that are missing people, or hold more', () => {
    expect(exactGroupChat([chat('SUB', 2), chat('BIG', 4)], 2)).toBeUndefined();
    expect(exactGroupChat([], 2)).toBeUndefined();
  });

  it('refuses a chat that reports no head count', () => {
    for (const space of [
      { name: 'spaces/AAA' },
      { name: 'spaces/AAA', membershipCount: {} },
      { name: 'spaces/AAA', membershipCount: { joinedDirectHumanUserCount: null } },
    ]) {
      expect(() => exactGroupChat([space], 2)).toThrow('without its member count');
    }
  });

  it('returns an exact chat even when it carries no name', () => {
    const space = { membershipCount: { joinedDirectHumanUserCount: 3 } };
    expect(exactGroupChat([space], 2)).toBe(space);
  });
});

describe('reusableConversation', () => {
  it('returns any existing conversation when no history state is asked for', () => {
    for (const space of [{}, { name: 'spaces/AAA', spaceHistoryState: 'HISTORY_OFF' }]) {
      expect(reusableConversation(space, undefined)).toBe(space);
    }
  });

  it('returns a conversation that reports the history state asked for', () => {
    for (const history of ['HISTORY_ON', 'HISTORY_OFF'] as const) {
      const space = { name: 'spaces/AAA', spaceHistoryState: history };
      expect(reusableConversation(space, history)).toBe(space);
    }
  });

  it('refuses a conversation that reports the other history state', () => {
    expect(() =>
      reusableConversation({ name: 'spaces/AAA', spaceHistoryState: 'HISTORY_OFF' }, 'HISTORY_ON'),
    ).toThrow(
      'FAILED_PRECONDITION: the existing conversation spaces/AAA reports HISTORY_OFF, not the requested HISTORY_ON. It was not changed; omit historyOn to use it as it is.',
    );
  });

  it('refuses a conversation whose history state is unspecified, null, or missing', () => {
    expect(() =>
      reusableConversation(
        { name: 'spaces/AAA', spaceHistoryState: 'HISTORY_STATE_UNSPECIFIED' },
        'HISTORY_OFF',
      ),
    ).toThrow('reports HISTORY_STATE_UNSPECIFIED, not the requested HISTORY_OFF');
    expect(() => reusableConversation({ spaceHistoryState: null }, 'HISTORY_ON')).toThrow(
      'the existing conversation (unnamed) reports no message history state, not the requested HISTORY_ON',
    );
    expect(() => reusableConversation({ name: 'spaces/AAA' }, 'HISTORY_ON')).toThrow(
      'FAILED_PRECONDITION',
    );
  });
});
