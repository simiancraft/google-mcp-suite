import { describe, expect, it } from 'bun:test';
import { Membership } from '../entities/Membership.js';
import {
  emailAlias,
  memberSegment,
  membershipName,
  nextMembershipPageToken,
  projectMembership,
  readMembershipPageToken,
  spaceName,
} from './membership.js';

describe('projectMembership', () => {
  it('projects a person with the hosted role and state vocabulary', () => {
    const result = projectMembership({
      name: 'spaces/ABC/members/1',
      member: { name: 'users/1', displayName: 'Sam', email: 'sam@example.org', type: 'HUMAN' },
      state: 'JOINED',
      role: 'ROLE_ASSISTANT_MANAGER',
      createTime: '2026-01-01T00:00:00Z',
    });
    expect(Membership.parse(result)).toStrictEqual({
      member: {
        userId: 'users/1',
        displayName: 'Sam',
        email: 'sam@example.org',
        userType: 'HUMAN',
      },
      state: 'JOINED',
      role: 'ASSISTANT_MANAGER',
      groupId: undefined,
    });
  });

  it('maps every concrete REST role and state', () => {
    const roles = ['ROLE_MEMBER', 'ROLE_MANAGER', 'ROLE_ASSISTANT_MANAGER'];
    expect(roles.map((role) => projectMembership({ role }).role)).toEqual([
      'MEMBER',
      'MANAGER',
      'ASSISTANT_MANAGER',
    ]);
    expect(['JOINED', 'INVITED'].map((state) => projectMembership({ state }).state)).toEqual([
      'JOINED',
      'INVITED',
    ]);
  });

  it('drops unspecified, non-member, and unknown values instead of coercing them', () => {
    for (const [state, role] of [
      ['MEMBERSHIP_STATE_UNSPECIFIED', 'MEMBERSHIP_ROLE_UNSPECIFIED'],
      ['NOT_A_MEMBER', 'ROLE_FUTURE'],
      [null, null],
    ] as const) {
      const result = projectMembership({ state, role });
      expect(JSON.parse(JSON.stringify(Membership.parse(result)))).toEqual({});
    }
    expect(JSON.parse(JSON.stringify(Membership.parse(projectMembership({}))))).toEqual({});
  });

  it('projects a Google Group by its resource name and an app without an email', () => {
    expect(projectMembership({ groupMember: { name: 'groups/G' }, state: 'INVITED' })).toEqual({
      member: undefined,
      state: 'INVITED',
      role: undefined,
      groupId: 'groups/G',
    });
    expect(projectMembership({ groupMember: {} }).groupId).toBeUndefined();
    expect(
      projectMembership({ member: { name: 'users/9', type: 'BOT', email: 'x' } }).member,
    ).toEqual({ userId: 'users/9', displayName: undefined, email: undefined, userType: 'APP' });
  });
});

describe('spaceName', () => {
  it('returns a conversation resource name unchanged', () => {
    expect(spaceName('spaces/AAAA-b_9')).toBe('spaces/AAAA-b_9');
  });

  it('refuses anything that is not exactly spaces/{space}', () => {
    for (const id of [
      '',
      'ABC',
      'spaces/',
      'spaces/ABC/',
      'spaces/ABC/members/1',
      'spaces/../users',
      'spaces/ABC?x=1',
      ' spaces/ABC',
      'users/ABC',
    ]) {
      expect(() => spaceName(id)).toThrow('conversationId');
    }
  });
});

describe('emailAlias', () => {
  it('returns an email address unchanged', () => {
    expect(emailAlias("o'neil+chat@sub.example.org")).toBe("o'neil+chat@sub.example.org");
  });

  it('refuses values that would change the resource path', () => {
    for (const email of [
      '',
      'sam',
      '@example.org',
      'sam@',
      'a@b@c',
      'a/b@c.d',
      'a@c.d#x',
      'a%2F@c.d',
    ]) {
      expect(() => emailAlias(email)).toThrow('memberEmail');
    }
  });

  it('names the input the refused email came from', () => {
    expect(() => emailAlias('sam')).toThrow('memberEmail must be a single email address.');
    expect(() => emailAlias('sam', 'Each participants entry')).toThrow(
      'Each participants entry must be a single email address.',
    );
    expect(emailAlias('sam@example.org', 'Each participants entry')).toBe('sam@example.org');
  });
});

describe('membershipName', () => {
  it('names a membership under its conversation by ID or by email', () => {
    expect(membershipName('spaces/ABC', '1')).toBe('spaces/ABC/members/1');
    expect(membershipName('spaces/ABC', 'sam@example.org')).toBe(
      'spaces/ABC/members/sam@example.org',
    );
  });

  it('refuses a conversation that is not exactly spaces/{space}', () => {
    expect(() => membershipName('spaces/ABC/members/2', '1')).toThrow('conversationId');
  });
});

describe('memberSegment', () => {
  it('returns the user segment of a users/{user} name', () => {
    expect(memberSegment('users/123456789')).toBe('123456789');
    expect(memberSegment('users/sam@example.org')).toBe('sam@example.org');
  });

  it('refuses users/me with the way to leave instead', () => {
    expect(() => memberSegment('users/me')).toThrow('To leave, identify yourself by memberEmail');
  });

  it('refuses the calling app, groups, and anything that is not one user name', () => {
    for (const id of [
      'users/app',
      'groups/G',
      'users',
      'users/',
      '123',
      'users/1/2',
      'users/1#x',
      ' users/1',
    ]) {
      expect(() => memberSegment(id)).toThrow('memberId must be a users/{user} name');
    }
  });
});

describe('membership page tokens', () => {
  it('starts with people when there is no token', () => {
    expect(readMembershipPageToken(undefined)).toEqual({ phase: 'people', cursor: undefined });
    expect(readMembershipPageToken('')).toEqual({ phase: 'people', cursor: undefined });
  });

  it('reads the phase and keeps the Google cursor whole', () => {
    expect(readMembershipPageToken('people:a:b=')).toEqual({ phase: 'people', cursor: 'a:b=' });
    expect(readMembershipPageToken('apps:c')).toEqual({ phase: 'apps', cursor: 'c' });
    expect(readMembershipPageToken('apps:')).toEqual({ phase: 'apps', cursor: undefined });
  });

  it('refuses a token this tool did not issue', () => {
    for (const token of ['opaque', 'people', 'bots:x', ':x', 'PEOPLE:x']) {
      expect(() => readMembershipPageToken(token)).toThrow('pageToken');
    }
  });

  it('continues a phase, then moves from people to apps, then ends', () => {
    expect(nextMembershipPageToken('people', 'g')).toBe('people:g');
    expect(nextMembershipPageToken('apps', 'g')).toBe('apps:g');
    expect(nextMembershipPageToken('people', undefined)).toBe('apps:');
    expect(nextMembershipPageToken('people', '')).toBe('apps:');
    expect(nextMembershipPageToken('apps', null)).toBeUndefined();
  });

  it('round-trips every token it issues', () => {
    for (const phase of ['people', 'apps'] as const) {
      const token = nextMembershipPageToken(phase, 'cursor:1');
      expect(readMembershipPageToken(token)).toEqual({ phase, cursor: 'cursor:1' });
    }
  });
});
